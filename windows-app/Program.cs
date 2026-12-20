using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace KellerDarts
{
    static class Program
    {
        [DllImport("kernel32.dll")]
        static extern bool AttachConsole(int dwProcessId);

        [STAThread]
        static int Main(string[] args)
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            string webappDir = Path.GetFullPath(Path.Combine(exeDir, "webapp"));
            string dataDir = Path.GetFullPath(Path.Combine(exeDir, "windows-server", "data"));

            // Headless mode for automated integration testing:
            // KellerDarts.exe --headless <port> <dataDir> [webappDir]
            if (args != null && args.Length >= 1 && string.Equals(args[0], "--headless", StringComparison.OrdinalIgnoreCase))
            {
                int port = 0;
                if (args.Length >= 2)
                {
                    int.TryParse(args[1], out port);
                }
                if (args.Length >= 3 && !string.IsNullOrEmpty(args[2]))
                {
                    dataDir = Path.GetFullPath(args[2]);
                }
                if (args.Length >= 4 && !string.IsNullOrEmpty(args[3]))
                {
                    webappDir = Path.GetFullPath(args[3]);
                }

                try
                {
                    DartsDataStore store = new DartsDataStore(dataDir);
                    DartsTcpHttpServer server = new DartsTcpHttpServer(webappDir, store, IPAddress.Loopback, null, port);
                    server.Start();
                    Console.WriteLine("READY:" + server.ActualPort);
                    Console.Out.Flush();

                    while (true)
                    {
                        string line = Console.In.ReadLine();
                        if (line == null || string.Equals(line.Trim(), "EXIT", StringComparison.OrdinalIgnoreCase))
                        {
                            break;
                        }
                    }

                    server.Stop();
                    return 0;
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine("ERROR:" + ex.Message);
                    Console.Error.Flush();
                    return 1;
                }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm(webappDir, dataDir));
            return 0;
        }
    }

    public class LanAddress
    {
        public string Name;
        public string Address;
        public IPAddress IpAddress;
        public IPAddress SubnetMask;
        public int Priority;

        public override string ToString()
        {
            return Address + " (" + Name + ")";
        }
    }

    public static class NetworkHelper
    {
        public static bool IsPrivateIpv4(IPAddress addr)
        {
            if (addr == null || addr.AddressFamily != AddressFamily.InterNetwork)
            {
                return false;
            }
            byte[] b = addr.GetAddressBytes();
            if (b[0] == 10)
            {
                return true;
            }
            if (b[0] == 172 && b[1] >= 16 && b[1] <= 31)
            {
                return true;
            }
            if (b[0] == 192 && b[1] == 168)
            {
                return true;
            }
            return false;
        }

        private static uint Ipv4ToUInt32(IPAddress addr)
        {
            byte[] b = addr.GetAddressBytes();
            return ((uint)b[0] << 24) | ((uint)b[1] << 16) | ((uint)b[2] << 8) | (uint)b[3];
        }

        public static bool IsClientAllowed(IPAddress clientAddr, IPAddress bindAddr, IPAddress subnetMask)
        {
            if (clientAddr == null || bindAddr == null)
            {
                return false;
            }
            if (IPAddress.IsLoopback(clientAddr))
            {
                return true;
            }
            if (IPAddress.IsLoopback(bindAddr))
            {
                return false;
            }
            if (clientAddr.AddressFamily != AddressFamily.InterNetwork || bindAddr.AddressFamily != AddressFamily.InterNetwork)
            {
                return false;
            }
            if (!IsPrivateIpv4(clientAddr) || !IsPrivateIpv4(bindAddr))
            {
                return false;
            }
            IPAddress effectiveMask = (subnetMask != null && subnetMask.AddressFamily == AddressFamily.InterNetwork && !subnetMask.Equals(IPAddress.Any))
                ? subnetMask
                : IPAddress.Parse("255.255.255.0");
            uint mask = Ipv4ToUInt32(effectiveMask);
            return (Ipv4ToUInt32(clientAddr) & mask) == (Ipv4ToUInt32(bindAddr) & mask);
        }

        public static List<LanAddress> GetLanAddresses()
        {
            List<LanAddress> list = new List<LanAddress>();
            try
            {
                NetworkInterface[] interfaces = NetworkInterface.GetAllNetworkInterfaces();
                for (int i = 0; i < interfaces.Length; i++)
                {
                    NetworkInterface ni = interfaces[i];
                    if (ni.OperationalStatus != OperationalStatus.Up)
                    {
                        continue;
                    }
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback ||
                        ni.NetworkInterfaceType == NetworkInterfaceType.Tunnel ||
                        ni.NetworkInterfaceType == NetworkInterfaceType.Ppp)
                    {
                        continue;
                    }
                    string lowerName = (ni.Name ?? "").ToLowerInvariant();
                    string lowerDesc = (ni.Description ?? "").ToLowerInvariant();
                    if (lowerDesc.Contains("virtual") || lowerDesc.Contains("vmware") ||
                        lowerDesc.Contains("virtualbox") || lowerDesc.Contains("hyper-v") ||
                        lowerName.Contains("vethernet") ||
                        lowerDesc.Contains("wireguard") || lowerName.Contains("wireguard") ||
                        lowerDesc.Contains("tailscale") || lowerName.Contains("tailscale") ||
                        lowerDesc.Contains("vpn") || lowerName.Contains("vpn") ||
                        lowerDesc.Contains("zerotier") || lowerName.Contains("zerotier") ||
                        lowerDesc.Contains("hamachi") || lowerName.Contains("hamachi") ||
                        lowerDesc.Contains("nordlynx") || lowerName.Contains("nordlynx") ||
                        lowerDesc.Contains("wintun") || lowerName.Contains("wintun") ||
                        lowerDesc.Contains("tap-windows") || lowerDesc.Contains("openvpn"))
                    {
                        continue;
                    }

                    IPInterfaceProperties props = ni.GetIPProperties();
                    for (int j = 0; j < props.UnicastAddresses.Count; j++)
                    {
                        UnicastIPAddressInformation uni = props.UnicastAddresses[j];
                        if (uni.Address.AddressFamily != AddressFamily.InterNetwork)
                        {
                            continue;
                        }
                        if (IPAddress.IsLoopback(uni.Address) || !IsPrivateIpv4(uni.Address))
                        {
                            continue;
                        }
                        string ip = uni.Address.ToString();
                        int prio = 3;
                        if (ip.StartsWith("192.168."))
                        {
                            prio = 0;
                        }
                        else if (ip.StartsWith("10."))
                        {
                            prio = 1;
                        }
                        else if (IsPrivate172(ip))
                        {
                            prio = 2;
                        }
                        if (lowerName.Contains("wi-fi") || lowerName.Contains("wlan") || lowerName.Contains("wireless"))
                        {
                            prio = prio - 1;
                        }
                        IPAddress mask = (uni.IPv4Mask != null && !uni.IPv4Mask.Equals(IPAddress.Any))
                            ? uni.IPv4Mask
                            : IPAddress.Parse("255.255.255.0");
                        LanAddress item = new LanAddress();
                        item.Name = ni.Name;
                        item.Address = ip;
                        item.IpAddress = uni.Address;
                        item.SubnetMask = mask;
                        item.Priority = prio;
                        list.Add(item);
                    }
                }
            }
            catch
            {
                // Ignore enumeration errors and return empty list
            }

            list.Sort(delegate(LanAddress a, LanAddress b)
            {
                return a.Priority.CompareTo(b.Priority);
            });
            return list;
        }

        private static bool IsPrivate172(string ip)
        {
            string[] parts = ip.Split('.');
            if (parts.Length < 2)
            {
                return false;
            }
            if (parts[0] != "172")
            {
                return false;
            }
            int second;
            if (int.TryParse(parts[1], out second))
            {
                return second >= 16 && second <= 31;
            }
            return false;
        }
    }

    public class DartsDataStore
    {
        private readonly string _dataDir;
        private readonly string _dataFile;
        private readonly string _activeGameFile;
        private readonly object _lock = new object();
        private readonly JavaScriptSerializer _serializer;

        public event EventHandler DataChanged;

        public string DataDir
        {
            get { return _dataDir; }
        }

        public string DataFile
        {
            get { return _dataFile; }
        }

        public DartsDataStore(string dataDir)
        {
            _dataDir = dataDir;
            _dataFile = Path.Combine(dataDir, "darts-data.json");
            _activeGameFile = Path.Combine(dataDir, "active-game.json");
            _serializer = new JavaScriptSerializer();
            _serializer.MaxJsonLength = 10 * 1024 * 1024;
            _serializer.RecursionLimit = 100;

            lock (_lock)
            {
                if (!Directory.Exists(_dataDir))
                {
                    Directory.CreateDirectory(_dataDir);
                }
                if (!File.Exists(_dataFile))
                {
                    Dictionary<string, object> init = NormalizeData(new Dictionary<string, object>());
                    WriteFileAtomic(_dataFile, SerializeJson(init));
                }
            }
        }

        public string SerializeJson(object obj)
        {
            return _serializer.Serialize(obj);
        }

        public Dictionary<string, object> ParseObject(string raw)
        {
            if (string.IsNullOrEmpty(raw) || raw.Trim().Length == 0)
            {
                return new Dictionary<string, object>();
            }
            object parsed = _serializer.DeserializeObject(raw);
            Dictionary<string, object> dict = parsed as Dictionary<string, object>;
            if (dict == null)
            {
                throw new InvalidDataException("Invalid JSON");
            }
            return dict;
        }

        private void WriteFileAtomic(string targetPath, string content)
        {
            if (!Directory.Exists(_dataDir))
            {
                Directory.CreateDirectory(_dataDir);
            }
            string tmpPath = targetPath + ".tmp";
            File.WriteAllText(tmpPath, content, new UTF8Encoding(false));
            if (File.Exists(targetPath))
            {
                File.Copy(tmpPath, targetPath, true);
                File.Delete(tmpPath);
            }
            else
            {
                File.Move(tmpPath, targetPath);
            }
        }

        private Dictionary<string, object> NormalizeData(Dictionary<string, object> src)
        {
            Dictionary<string, object> result = new Dictionary<string, object>();
            result["version"] = 1;
            result["updatedAt"] = DateTime.UtcNow.ToString("o");

            List<object> playersList = ExtractList(src, "players");
            List<object> matchesRaw = ExtractList(src, "matches");
            List<object> matchesList = new List<object>();
            int limit = matchesRaw.Count < 200 ? matchesRaw.Count : 200;
            for (int i = 0; i < limit; i++)
            {
                matchesList.Add(matchesRaw[i]);
            }

            result["players"] = playersList;
            result["matches"] = matchesList;
            return result;
        }

        private static List<object> ExtractList(Dictionary<string, object> src, string key)
        {
            List<object> list = new List<object>();
            if (src == null || !src.ContainsKey(key) || src[key] == null)
            {
                return list;
            }
            object val = src[key];
            object[] arr = val as object[];
            if (arr != null)
            {
                list.AddRange(arr);
                return list;
            }
            ArrayList al = val as ArrayList;
            if (al != null)
            {
                for (int i = 0; i < al.Count; i++)
                {
                    list.Add(al[i]);
                }
                return list;
            }
            List<object> lo = val as List<object>;
            if (lo != null)
            {
                list.AddRange(lo);
                return list;
            }
            return list;
        }

        private static string GetString(Dictionary<string, object> dict, string key, string fallback)
        {
            if (dict == null || !dict.ContainsKey(key) || dict[key] == null)
            {
                return fallback;
            }
            return Convert.ToString(dict[key]);
        }

        private Dictionary<string, object> LoadDataLocked()
        {
            try
            {
                if (!File.Exists(_dataFile))
                {
                    return NormalizeData(new Dictionary<string, object>());
                }
                string raw = File.ReadAllText(_dataFile, Encoding.UTF8);
                if (raw.Trim().Length == 0)
                {
                    return NormalizeData(new Dictionary<string, object>());
                }
                return NormalizeData(ParseObject(raw));
            }
            catch
            {
                return NormalizeData(new Dictionary<string, object>());
            }
        }

        private Dictionary<string, object> SaveDataLocked(Dictionary<string, object> data)
        {
            Dictionary<string, object> normalized = NormalizeData(data);
            WriteFileAtomic(_dataFile, SerializeJson(normalized));
            RaiseDataChanged();
            return normalized;
        }

        private void RaiseDataChanged()
        {
            EventHandler handler = DataChanged;
            if (handler != null)
            {
                handler(this, EventArgs.Empty);
            }
        }

        public Dictionary<string, object> GetData()
        {
            lock (_lock)
            {
                return LoadDataLocked();
            }
        }

        public string GetRawJson()
        {
            lock (_lock)
            {
                Dictionary<string, object> data = LoadDataLocked();
                return SerializeJson(data);
            }
        }

        public Dictionary<string, object> PutData(Dictionary<string, object> incoming)
        {
            lock (_lock)
            {
                return SaveDataLocked(incoming);
            }
        }

        public void GetStatsSummary(out int playersCount, out int matchesCount)
        {
            lock (_lock)
            {
                Dictionary<string, object> data = LoadDataLocked();
                playersCount = ExtractList(data, "players").Count;
                matchesCount = ExtractList(data, "matches").Count;
            }
        }

        public Dictionary<string, object> CreatePlayer(Dictionary<string, object> body)
        {
            string name = GetString(body, "name", "").Trim();
            if (name.Length > 20)
            {
                name = name.Substring(0, 20);
            }
            if (name.Length == 0)
            {
                return null;
            }

            lock (_lock)
            {
                Dictionary<string, object> current = LoadDataLocked();
                List<object> players = ExtractList(current, "players");

                string id = GetString(body, "id", "").Trim();
                if (id.Length == 0)
                {
                    long ms = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
                    Random rng = new Random();
                    id = "p_" + ms + "_" + rng.Next(10000);
                }

                Dictionary<string, object> statsObj = new Dictionary<string, object>();
                if (body.ContainsKey("stats") && body["stats"] is Dictionary<string, object>)
                {
                    statsObj = (Dictionary<string, object>)body["stats"];
                }

                Dictionary<string, object> player = new Dictionary<string, object>();
                player["id"] = id;
                player["name"] = name;
                player["color"] = GetString(body, "color", "#10b981");
                player["createdAt"] = GetString(body, "createdAt", DateTime.UtcNow.ToString("o"));
                player["stats"] = statsObj;

                players.Add(player);
                current["players"] = players;
                SaveDataLocked(current);
                return player;
            }
        }

        public Dictionary<string, object> UpdatePlayer(string id, Dictionary<string, object> body, out bool emptyNameError)
        {
            emptyNameError = false;
            lock (_lock)
            {
                Dictionary<string, object> current = LoadDataLocked();
                List<object> players = ExtractList(current, "players");
                for (int i = 0; i < players.Count; i++)
                {
                    Dictionary<string, object> p = players[i] as Dictionary<string, object>;
                    if (p == null)
                    {
                        continue;
                    }
                    if (GetString(p, "id", "") == id)
                    {
                        if (body.ContainsKey("name"))
                        {
                            string clean = GetString(body, "name", "").Trim();
                            if (clean.Length > 20)
                            {
                                clean = clean.Substring(0, 20);
                            }
                            if (clean.Length == 0)
                            {
                                emptyNameError = true;
                                return null;
                            }
                            p["name"] = clean;
                        }
                        if (body.ContainsKey("color"))
                        {
                            p["color"] = GetString(body, "color", GetString(p, "color", "#10b981"));
                        }
                        if (body.ContainsKey("stats") && body["stats"] is Dictionary<string, object>)
                        {
                            p["stats"] = body["stats"];
                        }
                        players[i] = p;
                        current["players"] = players;
                        SaveDataLocked(current);
                        return p;
                    }
                }
                return null;
            }
        }

        public bool DeletePlayer(string id)
        {
            lock (_lock)
            {
                Dictionary<string, object> current = LoadDataLocked();
                List<object> players = ExtractList(current, "players");
                List<object> next = new List<object>();
                bool found = false;
                for (int i = 0; i < players.Count; i++)
                {
                    Dictionary<string, object> p = players[i] as Dictionary<string, object>;
                    if (p != null && GetString(p, "id", "") == id)
                    {
                        found = true;
                    }
                    else
                    {
                        next.Add(players[i]);
                    }
                }
                if (found)
                {
                    current["players"] = next;
                    SaveDataLocked(current);
                }
                return found;
            }
        }

        public Dictionary<string, object> SaveMatch(object matchObj, List<object> updatedPlayers)
        {
            lock (_lock)
            {
                Dictionary<string, object> current = LoadDataLocked();

                if (updatedPlayers != null && updatedPlayers.Count > 0)
                {
                    Dictionary<string, Dictionary<string, object>> byId = new Dictionary<string, Dictionary<string, object>>();
                    List<string> extraOrder = new List<string>();
                    for (int i = 0; i < updatedPlayers.Count; i++)
                    {
                        Dictionary<string, object> up = updatedPlayers[i] as Dictionary<string, object>;
                        if (up == null)
                        {
                            continue;
                        }
                        string pid = GetString(up, "id", "");
                        if (pid.Length > 0)
                        {
                            if (!byId.ContainsKey(pid))
                            {
                                extraOrder.Add(pid);
                            }
                            byId[pid] = up;
                        }
                    }

                    List<object> existingPlayers = ExtractList(current, "players");
                    List<object> merged = new List<object>();
                    for (int i = 0; i < existingPlayers.Count; i++)
                    {
                        Dictionary<string, object> ex = existingPlayers[i] as Dictionary<string, object>;
                        string exId = ex != null ? GetString(ex, "id", "") : "";
                        if (exId.Length > 0 && byId.ContainsKey(exId))
                        {
                            merged.Add(byId[exId]);
                            byId.Remove(exId);
                        }
                        else
                        {
                            merged.Add(existingPlayers[i]);
                        }
                    }
                    for (int i = 0; i < extraOrder.Count; i++)
                    {
                        string pid = extraOrder[i];
                        if (byId.ContainsKey(pid))
                        {
                            merged.Add(byId[pid]);
                        }
                    }
                    current["players"] = merged;
                }

                List<object> oldMatches = ExtractList(current, "matches");
                List<object> newMatches = new List<object>();
                newMatches.Add(matchObj);
                int maxKeep = oldMatches.Count < 199 ? oldMatches.Count : 199;
                for (int i = 0; i < maxKeep; i++)
                {
                    newMatches.Add(oldMatches[i]);
                }
                current["matches"] = newMatches;
                return SaveDataLocked(current);
            }
        }

        public Dictionary<string, object> GetActiveGame()
        {
            lock (_lock)
            {
                try
                {
                    if (!File.Exists(_activeGameFile))
                    {
                        Dictionary<string, object> empty = new Dictionary<string, object>();
                        empty["game"] = null;
                        return empty;
                    }
                    string raw = File.ReadAllText(_activeGameFile, Encoding.UTF8);
                    if (raw.Trim().Length == 0)
                    {
                        Dictionary<string, object> empty = new Dictionary<string, object>();
                        empty["game"] = null;
                        return empty;
                    }
                    return ParseObject(raw);
                }
                catch
                {
                    Dictionary<string, object> empty = new Dictionary<string, object>();
                    empty["game"] = null;
                    return empty;
                }
            }
        }

        public void SaveActiveGame(Dictionary<string, object> body)
        {
            lock (_lock)
            {
                Dictionary<string, object> payload = new Dictionary<string, object>();
                if (body != null && body.ContainsKey("game"))
                {
                    payload["game"] = body["game"];
                }
                else
                {
                    payload["game"] = null;
                }
                payload["updatedAt"] = DateTime.UtcNow.ToString("o");
                WriteFileAtomic(_activeGameFile, SerializeJson(payload));
            }
        }

        public static bool HasPlayersArray(Dictionary<string, object> dict)
        {
            if (dict == null || !dict.ContainsKey("players") || dict["players"] == null)
            {
                return false;
            }
            object val = dict["players"];
            return (val is object[]) || (val is ArrayList) || (val is List<object>);
        }

        public static List<object> ExtractUpdatedPlayers(Dictionary<string, object> dict)
        {
            return ExtractList(dict, "updatedPlayers");
        }
    }

    public class DartsTcpHttpServer
    {
        private readonly string _webappDir;
        private readonly DartsDataStore _store;
        private readonly IPAddress _bindAddress;
        private readonly IPAddress _subnetMask;
        private readonly int _requestedPort;
        private TcpListener _listener;
        private Thread _acceptThread;
        private volatile bool _running;

        public int ActualPort { get; private set; }

        public bool IsRunning
        {
            get { return _running; }
        }

        public DartsTcpHttpServer(string webappDir, DartsDataStore store, int port)
            : this(webappDir, store, IPAddress.Loopback, null, port)
        {
        }

        public DartsTcpHttpServer(string webappDir, DartsDataStore store, IPAddress bindAddress, int port)
            : this(webappDir, store, bindAddress, null, port)
        {
        }

        public DartsTcpHttpServer(string webappDir, DartsDataStore store, IPAddress bindAddress, IPAddress subnetMask, int port)
        {
            _webappDir = Path.GetFullPath(webappDir);
            _store = store;
            _bindAddress = bindAddress ?? IPAddress.Loopback;
            _subnetMask = subnetMask;
            _requestedPort = port;
        }

        public void Start()
        {
            if (_running)
            {
                return;
            }
            _listener = new TcpListener(_bindAddress, _requestedPort);
            _listener.Server.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
            _listener.Start();
            ActualPort = ((IPEndPoint)_listener.LocalEndpoint).Port;
            _running = true;

            _acceptThread = new Thread(AcceptLoop);
            _acceptThread.IsBackground = true;
            _acceptThread.Start();
        }

        public void Stop()
        {
            _running = false;
            if (_listener != null)
            {
                try
                {
                    _listener.Stop();
                }
                catch
                {
                    // Ignore stop exceptions
                }
                _listener = null;
            }
        }

        private void AcceptLoop()
        {
            while (_running)
            {
                try
                {
                    TcpClient client = _listener.AcceptTcpClient();
                    IPEndPoint remoteEp = client.Client != null ? client.Client.RemoteEndPoint as IPEndPoint : null;
                    if (remoteEp == null || !NetworkHelper.IsClientAllowed(remoteEp.Address, _bindAddress, _subnetMask))
                    {
                        try
                        {
                            client.Close();
                        }
                        catch
                        {
                            // Ignore close errors
                        }
                        continue;
                    }
                    ThreadPool.QueueUserWorkItem(HandleClient, client);
                }
                catch
                {
                    if (!_running)
                    {
                        break;
                    }
                }
            }
        }

        private void HandleClient(object state)
        {
            TcpClient client = (TcpClient)state;
            try
            {
                using (client)
                {
                    IPEndPoint remoteEp = client.Client != null ? client.Client.RemoteEndPoint as IPEndPoint : null;
                    if (remoteEp == null || !NetworkHelper.IsClientAllowed(remoteEp.Address, _bindAddress, _subnetMask))
                    {
                        return;
                    }
                    client.ReceiveTimeout = 10000;
                    client.SendTimeout = 10000;
                    NetworkStream stream = client.GetStream();

                    string requestLine = ReadAsciiLine(stream);
                    if (string.IsNullOrEmpty(requestLine))
                    {
                        return;
                    }

                    string[] parts = requestLine.Split(' ');
                    if (parts.Length < 2)
                    {
                        SendJson(stream, 400, "Bad Request", MakeError("Invalid request"));
                        return;
                    }

                    string method = parts[0].ToUpperInvariant();
                    string target = parts[1];
                    int qIdx = target.IndexOf('?');
                    string rawPath = qIdx >= 0 ? target.Substring(0, qIdx) : target;
                    string pathname = Uri.UnescapeDataString(rawPath);

                    Dictionary<string, string> headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    while (true)
                    {
                        string line = ReadAsciiLine(stream);
                        if (string.IsNullOrEmpty(line))
                        {
                            break;
                        }
                        int colon = line.IndexOf(':');
                        if (colon > 0)
                        {
                            string key = line.Substring(0, colon).Trim();
                            string val = line.Substring(colon + 1).Trim();
                            headers[key] = val;
                        }
                    }

                    int contentLength = 0;
                    if (headers.ContainsKey("content-length"))
                    {
                        int.TryParse(headers["content-length"], out contentLength);
                    }
                    if (contentLength > 10 * 1024 * 1024)
                    {
                        SendJson(stream, 413, "Payload Too Large", MakeError("Body too large (max 10 MB)"));
                        return;
                    }

                    byte[] bodyBytes = contentLength > 0 ? ReadExactBytes(stream, contentLength) : new byte[0];

                    if (method == "OPTIONS")
                    {
                        SendEmpty(stream, 204, "No Content");
                        return;
                    }

                    if (pathname.StartsWith("/api/"))
                    {
                        HandleApi(method, pathname, bodyBytes, stream);
                    }
                    else
                    {
                        HandleStatic(pathname, stream);
                    }
                }
            }
            catch
            {
                // Ignore abruptly closed sockets
            }
        }

        private void HandleApi(string method, string pathname, byte[] bodyBytes, Stream output)
        {
            string bodyText = bodyBytes.Length > 0 ? Encoding.UTF8.GetString(bodyBytes) : "{}";
            try
            {
                if (pathname == "/api/health" && method == "GET")
                {
                    int playersCount;
                    int matchesCount;
                    _store.GetStatsSummary(out playersCount, out matchesCount);
                    Dictionary<string, object> health = new Dictionary<string, object>();
                    health["ok"] = true;
                    health["app"] = "KellerDarts";
                    health["hostType"] = "Windows App";
                    health["time"] = DateTime.UtcNow.ToString("o");
                    health["playersCount"] = playersCount;
                    health["matchesCount"] = matchesCount;
                    SendJson(output, 200, "OK", health);
                    return;
                }

                if (pathname == "/api/data" && method == "GET")
                {
                    SendJson(output, 200, "OK", _store.GetData());
                    return;
                }

                if (pathname == "/api/data" && method == "PUT")
                {
                    Dictionary<string, object> body = _store.ParseObject(bodyText);
                    if (!DartsDataStore.HasPlayersArray(body))
                    {
                        SendJson(output, 400, "Bad Request", MakeError("players array is missing"));
                        return;
                    }
                    SendJson(output, 200, "OK", _store.PutData(body));
                    return;
                }

                if (pathname == "/api/players" && method == "POST")
                {
                    Dictionary<string, object> body = _store.ParseObject(bodyText);
                    Dictionary<string, object> created = _store.CreatePlayer(body);
                    if (created == null)
                    {
                        SendJson(output, 400, "Bad Request", MakeError("Player name cannot be empty"));
                    }
                    else
                    {
                        SendJson(output, 201, "Created", created);
                    }
                    return;
                }

                if (pathname.StartsWith("/api/players/"))
                {
                    string id = pathname.Substring("/api/players/".Length);
                    if (method == "PUT")
                    {
                        Dictionary<string, object> body = _store.ParseObject(bodyText);
                        bool emptyNameError;
                        Dictionary<string, object> updated = _store.UpdatePlayer(id, body, out emptyNameError);
                        if (emptyNameError)
                        {
                            SendJson(output, 400, "Bad Request", MakeError("Name cannot be empty"));
                        }
                        else if (updated == null)
                        {
                            SendJson(output, 404, "Not Found", MakeError("Player not found"));
                        }
                        else
                        {
                            SendJson(output, 200, "OK", updated);
                        }
                        return;
                    }
                    if (method == "DELETE")
                    {
                        bool ok = _store.DeletePlayer(id);
                        if (!ok)
                        {
                            SendJson(output, 404, "Not Found", MakeError("Player not found"));
                        }
                        else
                        {
                            Dictionary<string, object> res = new Dictionary<string, object>();
                            res["ok"] = true;
                            res["id"] = id;
                            SendJson(output, 200, "OK", res);
                        }
                        return;
                    }
                }

                if (pathname == "/api/matches" && method == "POST")
                {
                    Dictionary<string, object> body = _store.ParseObject(bodyText);
                    if (!body.ContainsKey("match") || body["match"] == null)
                    {
                        SendJson(output, 400, "Bad Request", MakeError("match object is missing"));
                        return;
                    }
                    List<object> updatedPlayers = DartsDataStore.ExtractUpdatedPlayers(body);
                    Dictionary<string, object> saved = _store.SaveMatch(body["match"], updatedPlayers);
                    SendJson(output, 200, "OK", saved);
                    return;
                }

                if (pathname == "/api/active-game" && method == "GET")
                {
                    SendJson(output, 200, "OK", _store.GetActiveGame());
                    return;
                }

                if (pathname == "/api/active-game" && method == "PUT")
                {
                    Dictionary<string, object> body = _store.ParseObject(bodyText);
                    _store.SaveActiveGame(body);
                    Dictionary<string, object> res = new Dictionary<string, object>();
                    res["ok"] = true;
                    SendJson(output, 200, "OK", res);
                    return;
                }

                SendJson(output, 404, "Not Found", MakeError("API endpoint not found"));
            }
            catch (Exception ex)
            {
                SendJson(output, 500, "Internal Server Error", MakeError(ex.Message));
            }
        }

        private void HandleStatic(string pathname, Stream output)
        {
            string rel = (pathname == "/" || pathname.Length == 0) ? "index.html" : pathname.TrimStart('/');
            rel = rel.Replace('/', Path.DirectorySeparatorChar);
            string fullPath = Path.GetFullPath(Path.Combine(_webappDir, rel));

            string normalizedRoot = _webappDir.TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            if (!fullPath.StartsWith(normalizedRoot, StringComparison.OrdinalIgnoreCase))
            {
                SendJson(output, 403, "Forbidden", MakeError("Access denied"));
                return;
            }
            if (!File.Exists(fullPath))
            {
                SendJson(output, 404, "Not Found", MakeError("File not found"));
                return;
            }

            byte[] content = File.ReadAllBytes(fullPath);
            string mime = GuessMimeType(fullPath);
            SendBytes(output, 200, "OK", mime, content);
        }

        private static string GuessMimeType(string filePath)
        {
            string ext = Path.GetExtension(filePath).ToLowerInvariant();
            if (ext == ".html") return "text/html; charset=utf-8";
            if (ext == ".css") return "text/css; charset=utf-8";
            if (ext == ".js") return "application/javascript; charset=utf-8";
            if (ext == ".json") return "application/json; charset=utf-8";
            if (ext == ".svg") return "image/svg+xml";
            if (ext == ".png") return "image/png";
            if (ext == ".jpg" || ext == ".jpeg") return "image/jpeg";
            if (ext == ".ico") return "image/x-icon";
            return "application/octet-stream";
        }

        private static Dictionary<string, object> MakeError(string message)
        {
            Dictionary<string, object> err = new Dictionary<string, object>();
            err["error"] = message ?? "Error";
            return err;
        }

        private void SendJson(Stream output, int code, string reason, object payload)
        {
            string json = _store.SerializeJson(payload);
            byte[] bytes = Encoding.UTF8.GetBytes(json);
            SendBytes(output, code, reason, "application/json; charset=utf-8", bytes);
        }

        private static void SendBytes(Stream output, int code, string reason, string contentType, byte[] bytes)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(code).Append(" ").Append(reason).Append("\r\n");
            sb.Append("Content-Type: ").Append(contentType).Append("\r\n");
            sb.Append("Content-Length: ").Append(bytes.Length).Append("\r\n");
            sb.Append("Cache-Control: no-cache, no-store, must-revalidate\r\n");
            sb.Append("Connection: close\r\n\r\n");
            byte[] headerBytes = Encoding.ASCII.GetBytes(sb.ToString());
            output.Write(headerBytes, 0, headerBytes.Length);
            output.Write(bytes, 0, bytes.Length);
            output.Flush();
        }

        private static void SendEmpty(Stream output, int code, string reason)
        {
            StringBuilder sb = new StringBuilder();
            sb.Append("HTTP/1.1 ").Append(code).Append(" ").Append(reason).Append("\r\n");
            sb.Append("Content-Length: 0\r\n");
            sb.Append("Connection: close\r\n\r\n");
            byte[] headerBytes = Encoding.ASCII.GetBytes(sb.ToString());
            output.Write(headerBytes, 0, headerBytes.Length);
            output.Flush();
        }

        private static string ReadAsciiLine(Stream input)
        {
            MemoryStream ms = new MemoryStream();
            while (true)
            {
                int b = input.ReadByte();
                if (b == -1)
                {
                    if (ms.Length == 0)
                    {
                        return null;
                    }
                    break;
                }
                if (b == '\n')
                {
                    break;
                }
                if (b != '\r')
                {
                    ms.WriteByte((byte)b);
                }
                if (ms.Length > 8192)
                {
                    break;
                }
            }
            return Encoding.GetEncoding("ISO-8859-1").GetString(ms.ToArray());
        }

        private static byte[] ReadExactBytes(Stream input, int count)
        {
            byte[] buf = new byte[count];
            int offset = 0;
            while (offset < count)
            {
                int read = input.Read(buf, offset, count - offset);
                if (read <= 0)
                {
                    break;
                }
                offset += read;
            }
            if (offset == count)
            {
                return buf;
            }
            byte[] trimmed = new byte[offset];
            Array.Copy(buf, 0, trimmed, 0, offset);
            return trimmed;
        }
    }

    public class SettingsForm : Form
    {
        private readonly Color BgDark = Color.FromArgb(14, 19, 25);
        private readonly Color CardDark = Color.FromArgb(22, 30, 39);
        private readonly Color BorderDark = Color.FromArgb(38, 49, 61);
        private readonly Color TextPrimary = Color.FromArgb(241, 245, 249);
        private readonly Color TextSecondary = Color.FromArgb(148, 163, 184);
        private readonly Color DartsBlue = Color.FromArgb(14, 165, 233);

        private readonly DartsDataStore _store;
        private readonly MainForm _ownerForm;
        private Label _lblStats;
        private ComboBox _cmbNet;
        private NumericUpDown _numPort;
        private Label _lblMsg;

        public SettingsForm(MainForm ownerForm, DartsDataStore store, int currentPort, string selectedIp, bool isServerRunning)
        {
            _ownerForm = ownerForm;
            _store = store;

            Text = "Settings";
            ClientSize = new Size(400, 330);
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterParent;
            BackColor = BgDark;
            ForeColor = TextPrimary;
            Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);

            // Server Settings Card
            Panel srvCard = new Panel();
            srvCard.Location = new Point(16, 16);
            srvCard.Size = new Size(368, 118);
            srvCard.BackColor = CardDark;
            Controls.Add(srvCard);

            Label lblSrvHead = new Label();
            lblSrvHead.Text = "SERVER";
            lblSrvHead.ForeColor = TextSecondary;
            lblSrvHead.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
            lblSrvHead.Location = new Point(14, 12);
            lblSrvHead.Size = new Size(340, 16);
            srvCard.Controls.Add(lblSrvHead);

            Label lblPort = new Label();
            lblPort.Text = "Port";
            lblPort.ForeColor = TextSecondary;
            lblPort.Location = new Point(14, 42);
            lblPort.Size = new Size(70, 20);
            srvCard.Controls.Add(lblPort);

            _numPort = new NumericUpDown();
            _numPort.Location = new Point(92, 38);
            _numPort.Size = new Size(100, 26);
            _numPort.Minimum = 1024;
            _numPort.Maximum = 65535;
            _numPort.Value = currentPort >= 1024 && currentPort <= 65535 ? currentPort : 8080;
            _numPort.BackColor = BgDark;
            _numPort.ForeColor = TextPrimary;
            _numPort.Enabled = !isServerRunning;
            srvCard.Controls.Add(_numPort);

            Label lblNet = new Label();
            lblNet.Text = "Network";
            lblNet.ForeColor = TextSecondary;
            lblNet.Location = new Point(14, 78);
            lblNet.Size = new Size(70, 20);
            srvCard.Controls.Add(lblNet);

            _cmbNet = new ComboBox();
            _cmbNet.Location = new Point(92, 74);
            _cmbNet.Size = new Size(260, 26);
            _cmbNet.DropDownStyle = ComboBoxStyle.DropDownList;
            _cmbNet.BackColor = BgDark;
            _cmbNet.ForeColor = TextPrimary;
            _cmbNet.FlatStyle = FlatStyle.Flat;
            List<LanAddress> addrs = NetworkHelper.GetLanAddresses();
            int selIdx = 0;
            for (int i = 0; i < addrs.Count; i++)
            {
                _cmbNet.Items.Add(addrs[i]);
                if (!string.IsNullOrEmpty(selectedIp) && addrs[i].Address == selectedIp)
                {
                    selIdx = i;
                }
            }
            if (_cmbNet.Items.Count == 0)
            {
                LanAddress local = new LanAddress();
                local.Name = "Localhost";
                local.Address = "127.0.0.1";
                local.Priority = 9;
                _cmbNet.Items.Add(local);
            }
            _cmbNet.SelectedIndex = selIdx;
            _cmbNet.Enabled = !isServerRunning;
            srvCard.Controls.Add(_cmbNet);

            // Storage & Backup Card
            Panel storeCard = new Panel();
            storeCard.Location = new Point(16, 148);
            storeCard.Size = new Size(368, 122);
            storeCard.BackColor = CardDark;
            Controls.Add(storeCard);

            Label lblStoreHead = new Label();
            lblStoreHead.Text = "STORAGE & BACKUP";
            lblStoreHead.ForeColor = TextSecondary;
            lblStoreHead.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
            lblStoreHead.Location = new Point(14, 12);
            lblStoreHead.Size = new Size(340, 16);
            storeCard.Controls.Add(lblStoreHead);

            _lblStats = new Label();
            _lblStats.ForeColor = TextPrimary;
            _lblStats.Location = new Point(14, 34);
            _lblStats.Size = new Size(340, 22);
            storeCard.Controls.Add(_lblStats);

            Button btnSave = MakeBtn("Save JSON", new Point(14, 68), new Size(110, 36), DartsBlue, Color.White);
            btnSave.Click += OnSaveClick;
            storeCard.Controls.Add(btnSave);

            Button btnLoad = MakeBtn("Restore JSON", new Point(132, 68), new Size(114, 36), BorderDark, TextPrimary);
            btnLoad.Click += OnLoadClick;
            storeCard.Controls.Add(btnLoad);

            Button btnFolder = MakeBtn("Open Folder", new Point(254, 68), new Size(100, 36), BorderDark, TextPrimary);
            btnFolder.Click += delegate(object s, EventArgs e)
            {
                try
                {
                    Process.Start("explorer.exe", _store.DataDir);
                }
                catch (Exception ex)
                {
                    _lblMsg.Text = ex.Message;
                }
            };
            storeCard.Controls.Add(btnFolder);

            _lblMsg = new Label();
            _lblMsg.Location = new Point(18, 282);
            _lblMsg.Size = new Size(260, 26);
            _lblMsg.ForeColor = TextSecondary;
            _lblMsg.Font = new Font("Segoe UI", 8.5f, FontStyle.Regular);
            Controls.Add(_lblMsg);

            Button btnDone = MakeBtn("Done", new Point(288, 280), new Size(96, 34), BorderDark, TextPrimary);
            btnDone.Click += delegate(object s, EventArgs e)
            {
                LanAddress sel = _cmbNet.SelectedItem as LanAddress;
                string ip = sel != null ? sel.Address : "";
                _ownerForm.ApplySettings((int)_numPort.Value, ip);
                DialogResult = DialogResult.OK;
                Close();
            };
            Controls.Add(btnDone);

            RefreshStats();
        }

        private Button MakeBtn(string text, Point loc, Size size, Color bg, Color fg)
        {
            Button btn = new Button();
            btn.Text = text;
            btn.Location = loc;
            btn.Size = size;
            btn.BackColor = bg;
            btn.ForeColor = fg;
            btn.FlatStyle = FlatStyle.Flat;
            btn.FlatAppearance.BorderSize = 0;
            btn.Font = new Font("Segoe UI", 9f, FontStyle.Bold);
            btn.Cursor = Cursors.Hand;
            return btn;
        }

        private void RefreshStats()
        {
            int players;
            int matches;
            _store.GetStatsSummary(out players, out matches);
            _lblStats.Text = string.Format("{0} players \u00B7 {1} matches", players, matches);
        }

        private void OnSaveClick(object sender, EventArgs e)
        {
            SaveFileDialog dlg = new SaveFileDialog();
            dlg.Filter = "JSON files (*.json)|*.json|All files (*.*)|*.*";
            dlg.FileName = "kellerdarts-backup-" + DateTime.Now.ToString("yyyy-MM-dd") + ".json";
            if (dlg.ShowDialog() == DialogResult.OK)
            {
                try
                {
                    File.WriteAllText(dlg.FileName, _store.GetRawJson(), new UTF8Encoding(false));
                    _lblMsg.Text = "Backup saved.";
                }
                catch (Exception ex)
                {
                    MessageBox.Show("Failed to save backup:\n" + ex.Message, "KellerDarts", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }

        private void OnLoadClick(object sender, EventArgs e)
        {
            OpenFileDialog dlg = new OpenFileDialog();
            dlg.Filter = "JSON files (*.json)|*.json|All files (*.*)|*.*";
            if (dlg.ShowDialog() == DialogResult.OK)
            {
                try
                {
                    string raw = File.ReadAllText(dlg.FileName, Encoding.UTF8);
                    Dictionary<string, object> parsed = _store.ParseObject(raw);
                    if (!DartsDataStore.HasPlayersArray(parsed))
                    {
                        MessageBox.Show("Invalid backup file.", "KellerDarts", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                        return;
                    }
                    _store.PutData(parsed);
                    RefreshStats();
                    _lblMsg.Text = "Backup restored.";
                }
                catch (Exception ex)
                {
                    MessageBox.Show("Failed to restore backup:\n" + ex.Message, "KellerDarts", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
            }
        }
    }

    public class MainForm : Form
    {
        private readonly Color BgDark = Color.FromArgb(14, 19, 25);
        private readonly Color CardDark = Color.FromArgb(22, 30, 39);
        private readonly Color BorderDark = Color.FromArgb(38, 49, 61);
        private readonly Color TextPrimary = Color.FromArgb(241, 245, 249);
        private readonly Color TextSecondary = Color.FromArgb(148, 163, 184);
        private readonly Color DartsGreen = Color.FromArgb(16, 185, 129);
        private readonly Color DartsGreenDark = Color.FromArgb(4, 33, 23);
        private readonly Color DartsAmber = Color.FromArgb(245, 158, 11);
        private readonly Color DartsRed = Color.FromArgb(244, 63, 94);
        private readonly Color DartsBlue = Color.FromArgb(14, 165, 233);

        private readonly string _webappDir;
        private readonly DartsDataStore _store;
        private DartsTcpHttpServer _lanServer;
        private DartsTcpHttpServer _localServer;

        private int _configuredPort = 8080;
        private string _preferredIp = "";

        private Label _lblStatus;
        private Label _lblToast;
        private Button _btnPlayLocal;
        private Button _btnToggle;
        private Panel _runningActionsPanel;
        private Button _btnCopyUrl;
        private Button _btnOpenBrowser;

        public MainForm(string webappDir, string dataDir)
        {
            _webappDir = webappDir;
            _store = new DartsDataStore(dataDir);

            List<LanAddress> addrs = NetworkHelper.GetLanAddresses();
            if (addrs.Count > 0)
            {
                _preferredIp = addrs[0].Address;
            }

            InitializeUi();
            UpdateServerUi(false);
        }

        public void ApplySettings(int port, string ip)
        {
            _configuredPort = port;
            if (!string.IsNullOrEmpty(ip))
            {
                _preferredIp = ip;
            }
        }

        private Icon CreateDartboardIcon()
        {
            Bitmap bmp = new Bitmap(48, 48);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);
                using (Brush bg = new SolidBrush(BgDark))
                {
                    g.FillEllipse(bg, 2, 2, 44, 44);
                }
                using (Pen greenPen = new Pen(DartsGreen, 4f))
                {
                    g.DrawEllipse(greenPen, 5, 5, 38, 38);
                }
                using (Pen amberPen = new Pen(DartsAmber, 3f))
                {
                    g.DrawEllipse(amberPen, 13, 13, 22, 22);
                }
                using (Brush bull = new SolidBrush(DartsRed))
                {
                    g.FillEllipse(bull, 20, 20, 8, 8);
                }
            }
            return Icon.FromHandle(bmp.GetHicon());
        }

        private void InitializeUi()
        {
            Text = "KellerDarts";
            ClientSize = new Size(380, 326);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = BgDark;
            ForeColor = TextPrimary;
            Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
            Icon = CreateDartboardIcon();

            // Minimal header
            PictureBox picLogo = new PictureBox();
            picLogo.Location = new Point(22, 18);
            picLogo.Size = new Size(34, 34);
            picLogo.SizeMode = PictureBoxSizeMode.StretchImage;
            picLogo.Image = Icon.ToBitmap();
            Controls.Add(picLogo);

            Label lblTitle = new Label();
            lblTitle.Text = "KellerDarts";
            lblTitle.Font = new Font("Segoe UI", 17f, FontStyle.Bold);
            lblTitle.ForeColor = TextPrimary;
            lblTitle.AutoSize = true;
            lblTitle.Location = new Point(64, 18);
            Controls.Add(lblTitle);

            Button btnSettings = CreateFlatButton("\u2699", new Point(322, 16), new Size(38, 38), CardDark, TextSecondary);
            btnSettings.Font = new Font("Segoe UI Symbol", 14f, FontStyle.Regular);
            btnSettings.Click += OnOpenSettingsClick;
            Controls.Add(btnSettings);

            // Status pill line (no IP, no port)
            _lblStatus = new Label();
            _lblStatus.Location = new Point(22, 72);
            _lblStatus.Size = new Size(336, 24);
            _lblStatus.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
            _lblStatus.TextAlign = ContentAlignment.MiddleCenter;
            Controls.Add(_lblStatus);

            // Primary Action 1: Play Locally (no LAN hosting)
            _btnPlayLocal = CreateFlatButton("Play Locally", new Point(22, 110), new Size(336, 54), DartsBlue, Color.White);
            _btnPlayLocal.Font = new Font("Segoe UI", 12.5f, FontStyle.Bold);
            _btnPlayLocal.Click += OnPlayLocallyClick;
            Controls.Add(_btnPlayLocal);

            // Primary Action 2: Start / Stop LAN Server
            _btnToggle = CreateFlatButton("Start Server", new Point(22, 178), new Size(336, 54), DartsGreen, DartsGreenDark);
            _btnToggle.Font = new Font("Segoe UI", 12.5f, FontStyle.Bold);
            _btnToggle.Click += OnToggleServerClick;
            Controls.Add(_btnToggle);

            // Action row shown only while LAN Server is running
            _runningActionsPanel = new Panel();
            _runningActionsPanel.Location = new Point(22, 246);
            _runningActionsPanel.Size = new Size(336, 40);
            _runningActionsPanel.BackColor = BgDark;
            _runningActionsPanel.Visible = false;
            Controls.Add(_runningActionsPanel);

            _btnCopyUrl = CreateFlatButton("Copy URL", new Point(0, 0), new Size(162, 40), CardDark, TextPrimary);
            _btnCopyUrl.Click += delegate(object s, EventArgs e)
            {
                if (_lanServer != null && _lanServer.IsRunning)
                {
                    Clipboard.SetText(BuildLanUrl(_lanServer.ActualPort));
                    ShowHint("URL copied");
                }
            };
            _runningActionsPanel.Controls.Add(_btnCopyUrl);

            _btnOpenBrowser = CreateFlatButton("Open in Browser", new Point(174, 0), new Size(162, 40), CardDark, TextPrimary);
            _btnOpenBrowser.Click += delegate(object s, EventArgs e)
            {
                if (_lanServer != null && _lanServer.IsRunning)
                {
                    LaunchWebAppUrl(BuildLanUrl(_lanServer.ActualPort));
                }
            };
            _runningActionsPanel.Controls.Add(_btnOpenBrowser);

            _lblToast = new Label();
            _lblToast.Location = new Point(22, 294);
            _lblToast.Size = new Size(336, 22);
            _lblToast.ForeColor = TextSecondary;
            _lblToast.Font = new Font("Segoe UI", 9f, FontStyle.Regular);
            _lblToast.TextAlign = ContentAlignment.MiddleCenter;
            Controls.Add(_lblToast);

            FormClosing += OnFormClosingHandler;
        }

        private Button CreateFlatButton(string text, Point loc, Size size, Color bg, Color fg)
        {
            Button btn = new Button();
            btn.Text = text;
            btn.Location = loc;
            btn.Size = size;
            btn.BackColor = bg;
            btn.ForeColor = fg;
            btn.FlatStyle = FlatStyle.Flat;
            btn.FlatAppearance.BorderSize = 0;
            btn.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            btn.Cursor = Cursors.Hand;
            return btn;
        }

        private bool VerifyWebappFolder()
        {
            if (!Directory.Exists(_webappDir) || !File.Exists(Path.Combine(_webappDir, "index.html")))
            {
                MessageBox.Show(
                    "Could not find the 'webapp' folder next to KellerDarts.exe.",
                    "KellerDarts",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return false;
            }
            return true;
        }

        private string BuildLanUrl(int port)
        {
            string ip = _preferredIp;
            if (string.IsNullOrEmpty(ip))
            {
                List<LanAddress> addrs = NetworkHelper.GetLanAddresses();
                ip = addrs.Count > 0 ? addrs[0].Address : "127.0.0.1";
            }
            return "http://" + ip + ":" + port;
        }

        private void LaunchWebAppUrl(string url)
        {
            // Try opening as a clean standalone app window (Edge or Chrome), fallback to default browser
            string[] candidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe")
            };
            for (int i = 0; i < candidates.Length; i++)
            {
                if (File.Exists(candidates[i]))
                {
                    try
                    {
                        Process.Start(candidates[i], "--app=" + url + " --window-size=1080,760");
                        return;
                    }
                    catch
                    {
                        // fall through
                    }
                }
            }
            Process.Start(url);
        }

        private void OnPlayLocallyClick(object sender, EventArgs e)
        {
            if (!VerifyWebappFolder())
            {
                return;
            }
            // If LAN server is already running, open it directly; otherwise start a loopback-only server (not visible on LAN)
            if (_lanServer != null && _lanServer.IsRunning)
            {
                LaunchWebAppUrl(BuildLanUrl(_lanServer.ActualPort));
                return;
            }
            if (_localServer == null || !_localServer.IsRunning)
            {
                try
                {
                    _localServer = new DartsTcpHttpServer(_webappDir, _store, IPAddress.Loopback, 0);
                    _localServer.Start();
                }
                catch (Exception ex)
                {
                    MessageBox.Show("Could not open local mode:\n" + ex.Message, "KellerDarts", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
            }
            LaunchWebAppUrl("http://127.0.0.1:" + _localServer.ActualPort);
            ShowHint("Opened locally");
        }

        private void OnToggleServerClick(object sender, EventArgs e)
        {
            if (_lanServer != null && _lanServer.IsRunning)
            {
                StopLanServer();
            }
            else
            {
                StartLanServer();
            }
        }

        private void StartLanServer()
        {
            if (!VerifyWebappFolder())
            {
                return;
            }
            List<LanAddress> addrs = NetworkHelper.GetLanAddresses();
            if (addrs.Count == 0)
            {
                MessageBox.Show(
                    "No local Wi-Fi or LAN network found. Connect to a local network first.",
                    "KellerDarts",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                return;
            }
            LanAddress selected = addrs[0];
            if (!string.IsNullOrEmpty(_preferredIp))
            {
                for (int i = 0; i < addrs.Count; i++)
                {
                    if (addrs[i].Address == _preferredIp)
                    {
                        selected = addrs[i];
                        break;
                    }
                }
            }
            _preferredIp = selected.Address;
            try
            {
                _lanServer = new DartsTcpHttpServer(_webappDir, _store, selected.IpAddress, selected.SubnetMask, _configuredPort);
                _lanServer.Start();
                UpdateServerUi(true);
                ShowHint("Ready on local network");
            }
            catch (Exception ex)
            {
                _lanServer = null;
                UpdateServerUi(false);
                MessageBox.Show("Could not start server:\n" + ex.Message, "KellerDarts", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private void StopLanServer()
        {
            if (_lanServer != null)
            {
                _lanServer.Stop();
                _lanServer = null;
            }
            UpdateServerUi(false);
            ShowHint("Server stopped");
        }

        private void UpdateServerUi(bool running)
        {
            if (running)
            {
                _lblStatus.Text = "\u25CF Server Running";
                _lblStatus.ForeColor = DartsGreen;
                _btnToggle.Text = "Stop Server";
                _btnToggle.BackColor = DartsRed;
                _btnToggle.ForeColor = Color.White;
                _runningActionsPanel.Visible = true;
            }
            else
            {
                _lblStatus.Text = "\u25CF Server Off";
                _lblStatus.ForeColor = DartsAmber;
                _btnToggle.Text = "Start Server";
                _btnToggle.BackColor = DartsGreen;
                _btnToggle.ForeColor = DartsGreenDark;
                _runningActionsPanel.Visible = false;
            }
        }

        private void ShowHint(string msg)
        {
            _lblToast.Text = msg;
        }

        private void OnOpenSettingsClick(object sender, EventArgs e)
        {
            bool running = _lanServer != null && _lanServer.IsRunning;
            SettingsForm dlg = new SettingsForm(this, _store, _configuredPort, _preferredIp, running);
            dlg.ShowDialog(this);
        }

        private void OnFormClosingHandler(object sender, FormClosingEventArgs e)
        {
            if (_lanServer != null)
            {
                _lanServer.Stop();
                _lanServer = null;
            }
            if (_localServer != null)
            {
                _localServer.Stop();
                _localServer = null;
            }
        }
    }
}
