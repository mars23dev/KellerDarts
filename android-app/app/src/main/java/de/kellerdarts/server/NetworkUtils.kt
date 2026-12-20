package de.kellerdarts.server

import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections

object NetworkUtils {

    fun getLocalWifiIpAddress(): String? {
        return try {
            val interfaces = Collections.list(NetworkInterface.getNetworkInterfaces())
            val candidates = mutableListOf<Pair<Int, String>>()

            for (intf in interfaces) {
                if (!intf.isUp || intf.isLoopback) continue
                val ifName = intf.name.lowercase()
                for (addr in Collections.list(intf.inetAddresses)) {
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val ip = addr.hostAddress ?: continue
                        val priority = when {
                            ifName.startsWith("wlan") || ifName.startsWith("ap") -> 0
                            ip.startsWith("192.168.") -> 1
                            ip.startsWith("10.") -> 2
                            ip.startsWith("172.") -> 3
                            else -> 4
                        }
                        candidates.add(priority to ip)
                    }
                }
            }

            candidates.minByOrNull { it.first }?.second
        } catch (_: Exception) {
            null
        }
    }

    fun buildServerUrl(port: Int): String {
        val ip = getLocalWifiIpAddress() ?: "127.0.0.1"
        return "http://$ip:$port"
    }
}
