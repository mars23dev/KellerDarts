package de.kellerdarts.server

import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.util.Collections

data class LocalNetworkBinding(
    val address: Inet4Address,
    val ip: String,
    val prefixLength: Int,
    val interfaceName: String
)

object NetworkUtils {

    private val EXCLUDED_INTERFACE_PREFIXES = listOf(
        "rmnet", "r_rmnet", "ccmni", "pdp", "wwan", "clat", "v4-",
        "tun", "tap", "ppp", "wg", "tailscale", "utun",
        "dummy", "sit", "ip6tnl", "epdg", "ims", "seth_lte"
    )

    fun isExcludedInterface(name: String): Boolean {
        val lower = name.lowercase()
        return EXCLUDED_INTERFACE_PREFIXES.any { lower.startsWith(it) }
    }

    fun isPrivateIpv4(addr: Inet4Address): Boolean {
        val b = addr.address
        val o0 = b[0].toInt() and 0xFF
        val o1 = b[1].toInt() and 0xFF
        return when {
            o0 == 10 -> true
            o0 == 172 && o1 in 16..31 -> true
            o0 == 192 && o1 == 168 -> true
            else -> false
        }
    }

    private fun ipv4ToInt(addr: Inet4Address): Int {
        val b = addr.address
        return ((b[0].toInt() and 0xFF) shl 24) or
            ((b[1].toInt() and 0xFF) shl 16) or
            ((b[2].toInt() and 0xFF) shl 8) or
            (b[3].toInt() and 0xFF)
    }

    fun isSameSubnet(client: Inet4Address, host: Inet4Address, prefixLength: Int): Boolean {
        val safePrefix = if (prefixLength in 8..32) prefixLength else 24
        val mask = -1 shl (32 - safePrefix)
        return (ipv4ToInt(client) and mask) == (ipv4ToInt(host) and mask)
    }

    fun isClientAllowed(client: InetAddress?, host: Inet4Address, prefixLength: Int): Boolean {
        if (client !is Inet4Address) return false
        if (client.isLoopbackAddress) return true
        return isPrivateIpv4(client) && isPrivateIpv4(host) && isSameSubnet(client, host, prefixLength)
    }

    fun getLocalNetworkBinding(): LocalNetworkBinding? {
        return try {
            val interfaces = Collections.list(NetworkInterface.getNetworkInterfaces())
            val candidates = mutableListOf<Pair<Int, LocalNetworkBinding>>()

            for (intf in interfaces) {
                if (!intf.isUp || intf.isLoopback || intf.isPointToPoint) continue
                val ifName = intf.name.lowercase()
                if (isExcludedInterface(ifName)) continue

                for (ifAddr in intf.interfaceAddresses ?: emptyList()) {
                    val addr = ifAddr.address
                    if (addr is Inet4Address && !addr.isLoopbackAddress && isPrivateIpv4(addr)) {
                        val ip = addr.hostAddress ?: continue
                        val rawPrefix = ifAddr.networkPrefixLength.toInt()
                        val prefixLength = if (rawPrefix in 8..32) rawPrefix else 24
                        val priority = when {
                            ifName.startsWith("wlan") || ifName.startsWith("wifi") ||
                                ifName.startsWith("eth") || ifName.startsWith("en") -> 0
                            ifName.startsWith("ap") || ifName.startsWith("swlan") ||
                                ifName.startsWith("softap") || ifName.startsWith("usb") ||
                                ifName.startsWith("rndis") -> 1
                            ip.startsWith("192.168.") -> 2
                            ip.startsWith("10.") -> 3
                            ip.startsWith("172.") -> 4
                            else -> 5
                        }
                        candidates.add(priority to LocalNetworkBinding(addr, ip, prefixLength, intf.name))
                    }
                }
            }

            candidates.minByOrNull { it.first }?.second
        } catch (_: Exception) {
            null
        }
    }

    fun isIpv4AddressActive(targetIp: String): Boolean {
        return try {
            val interfaces = Collections.list(NetworkInterface.getNetworkInterfaces())
            for (intf in interfaces) {
                if (!intf.isUp || intf.isLoopback || intf.isPointToPoint) continue
                if (isExcludedInterface(intf.name)) continue
                for (ifAddr in intf.interfaceAddresses ?: emptyList()) {
                    val addr = ifAddr.address
                    if (addr is Inet4Address && addr.hostAddress == targetIp) {
                        return true
                    }
                }
            }
            false
        } catch (_: Exception) {
            false
        }
    }

    fun getLocalWifiIpAddress(): String? = getLocalNetworkBinding()?.ip

    fun buildServerUrl(port: Int): String {
        val ip = getLocalWifiIpAddress() ?: "127.0.0.1"
        return "http://$ip:$port"
    }
}
