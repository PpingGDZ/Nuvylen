// Nuvylen integration for the MIT-licensed N_m3u8DL-RE.
// Applied to all requests made by its shared HTTP client, including DASH
// segments, HLS keys, child manifests and redirects.
using System.Net;
using System.Net.Sockets;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Text.Json;

namespace N_m3u8DL_RE.Common.Util;

public static class NuvylenNetworkPolicy
{
    private static readonly string? CredentialOrigin = Environment.GetEnvironmentVariable("NUVYLEN_REQUEST_ORIGIN");
    // Capture the scope before Program removes secrets from the child
    // environment; avoid beforefieldinit delaying it until the first request.
    static NuvylenNetworkPolicy() { }
    public static bool Managed => Environment.GetEnvironmentVariable("NUVYLEN_NETWORK_POLICY") == "1";
    public static bool AllowLocal => Environment.GetEnvironmentVariable("NUVYLEN_ALLOW_LOCAL_NETWORK") == "1";
    private static readonly HashSet<string> PublicHeaders = new(StringComparer.OrdinalIgnoreCase)
    {
        "User-Agent", "Accept", "Accept-Encoding", "Accept-Language", "Referer", "Origin",
        "Range", "If-Range", "Cache-Control", "Pragma", "Connection"
    };

    public static void RequireHttp(string value)
    {
        if (!Managed) return;
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
            (uri.Scheme != "http" && uri.Scheme != "https") ||
            !string.IsNullOrEmpty(uri.UserInfo))
            throw new InvalidOperationException("NUVYLEN_POLICY: Only HTTP/HTTPS resources are allowed.");
    }

    public static Dictionary<string, string> ReadHeaders()
    {
        var json = Environment.GetEnvironmentVariable("NUVYLEN_REQUEST_HEADERS");
        if (string.IsNullOrEmpty(json)) return new();
        if (json.Length > 32768) throw new InvalidOperationException("NUVYLEN_POLICY: Request headers exceed the limit.");
        return JsonSerializer.Deserialize(json, HeaderJsonContext.Default.DictionaryStringString) ?? new();
    }

    public static bool IsPublic(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        var b = address.GetAddressBytes();
        if (b.Length == 4)
            return !(b[0] == 0 || b[0] == 10 || b[0] == 127 ||
                b[0] == 169 && b[1] == 254 || b[0] == 172 && b[1] >= 16 && b[1] <= 31 ||
                b[0] == 192 && (b[1] == 168 || b[1] == 0 && (b[2] == 0 || b[2] == 2)) ||
                b[0] == 100 && b[1] >= 64 && b[1] <= 127 ||
                b[0] == 198 && (b[1] == 18 || b[1] == 19 || b[1] == 51 && b[2] == 100) ||
                b[0] == 203 && b[1] == 0 && b[2] == 113 || b[0] >= 224);
        // Only global-unicast IPv6; exclude documentation, Teredo and 6to4.
        return b.Length == 16 && (b[0] & 0xe0) == 0x20 &&
            !(b[0] == 0x20 && b[1] == 0x01 && b[2] == 0x0d && b[3] == 0xb8) &&
            !(b[0] == 0x20 && b[1] == 0x01 && b[2] < 2) &&
            !(b[0] == 0x20 && b[1] == 0x02) &&
            !(b[0] == 0x3f && (b[1] & 0xf0) == 0xf0);
    }

    private static bool FakeIp(IPAddress address)
    {
        var bytes = address.GetAddressBytes();
        return bytes.Length == 4 && bytes[0] == 198 && bytes[1] is 18 or 19;
    }

    [DllImport("iphlpapi.dll")]
    private static extern uint GetBestInterface(uint destination, out uint index);

    public static bool UsesSystemTunnel(string host, IPAddress address)
    {
        // A benchmark literal, local adapter address or gateway is never a DNS
        // alias. Trust only an active local TUN owning the OS-selected route.
        if (!OperatingSystem.IsWindows() || IPAddress.TryParse(host.Trim('[', ']'), out _) || !FakeIp(address)) return false;
        try
        {
            if (GetBestInterface(BitConverter.ToUInt32(address.GetAddressBytes()), out var index) != 0) return false;
            foreach (var adapter in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (adapter.OperationalStatus != OperationalStatus.Up ||
                    !Regex.IsMatch(adapter.Description, @"^(Meta Tunnel|Mihomo|Clash|sing[- ]?box|sing[- ]?tun|Wintun)($|[\s(])", RegexOptions.IgnoreCase)) continue;
                var properties = adapter.GetIPProperties();
                if (properties.GetIPv4Properties()?.Index != index) continue;
                var local = properties.UnicastAddresses.Where(entry => entry.Address.AddressFamily == AddressFamily.InterNetwork).ToArray();
                if (!local.Any(entry => FakeIp(entry.Address))) continue;
                var target = address.GetAddressBytes();
                // Exclude the TUN interface's own connected subnet, including
                // its gateway. It is not a remote fake-IP resource.
                if (local.Any(entry => entry.Address.GetAddressBytes().Zip(entry.IPv4Mask.GetAddressBytes(), (ip, mask) => (byte)(ip & mask))
                    .SequenceEqual(target.Zip(entry.IPv4Mask.GetAddressBytes(), (ip, mask) => (byte)(ip & mask))))) return false;
                return true;
            }
        }
        catch (Exception error) when (error is NetworkInformationException or DllNotFoundException or EntryPointNotFoundException or PlatformNotSupportedException) { }
        return false;
    }

    public static async Task<IPAddress[]> Addresses(string host, CancellationToken cancellationToken, bool allowProxyFakeIp = false)
    {
        var addresses = await Dns.GetHostAddressesAsync(host.Trim('[', ']'), cancellationToken);
        var hostname = !IPAddress.TryParse(host.Trim('[', ']'), out _);
        if (addresses.Length == 0 || !AllowLocal && addresses.Any(a => !IsPublic(a) &&
            !(hostname && FakeIp(a) && (allowProxyFakeIp || UsesSystemTunnel(host, a)))))
            throw new InvalidOperationException("NUVYLEN_POLICY: Local or reserved network resource blocked.");
        return addresses;
    }

    public static HttpMessageHandler Create(SocketsHttpHandler transport)
    {
        if (!Managed) return transport;
        transport.UseCookies = false;
        transport.ConnectCallback = async (context, cancellationToken) =>
        {
            var uri = context.InitialRequestMessage.RequestUri!;
            // The handler chooses a proxy endpoint from trusted local settings.
            // Proxy-side DNS is controlled by that proxy; do not claim it is
            // pinned here. Direct connections use only the checked IPs below.
            var isProxy = transport.UseProxy &&
                (transport.Proxy ?? HttpClient.DefaultProxy).GetProxy(uri) is Uri proxy &&
                proxy != uri && proxy.IdnHost.Equals(context.DnsEndPoint.Host, StringComparison.OrdinalIgnoreCase) &&
                proxy.Port == context.DnsEndPoint.Port;
            var addresses = isProxy
                ? await Dns.GetHostAddressesAsync(context.DnsEndPoint.Host, cancellationToken)
                : await Addresses(context.DnsEndPoint.Host, cancellationToken);
            var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
            try
            {
                await socket.ConnectAsync(addresses, context.DnsEndPoint.Port, cancellationToken);
                return new NetworkStream(socket, ownsSocket: true);
            }
            catch { socket.Dispose(); throw; }
        };
        return new PolicyHandler(transport);
    }

    private sealed class PolicyHandler(SocketsHttpHandler transport) : DelegatingHandler(transport)
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var source = new Uri(CredentialOrigin ??
                throw new InvalidOperationException("NUVYLEN_POLICY: Missing credential origin."));
            var target = request.RequestUri!;
            var visited = new HashSet<string>(StringComparer.Ordinal);
            for (var hop = 0; hop < 10; hop++)
            {
                RequireHttp(target.AbsoluteUri);
                if (source.Scheme == "https" && target.Scheme != "https")
                    throw new InvalidOperationException("NUVYLEN_POLICY: HTTPS downgrade blocked.");
                if (!visited.Add(target.AbsoluteUri))
                    throw new InvalidOperationException("NUVYLEN_POLICY: Redirect loop blocked.");
                // Check every resource, even on an existing pooled connection.
                var routedProxy = transport.UseProxy ? (transport.Proxy ?? HttpClient.DefaultProxy).GetProxy(target) : target;
                await Addresses(target.IdnHost, cancellationToken, routedProxy != target);
                var outbound = new HttpRequestMessage(request.Method, target)
                {
                    // QUIC/HTTP3 does not use the socket callback above.
                    // Keep managed transfers on the validated TCP path.
                    Version = request.Version > HttpVersion.Version20 ? HttpVersion.Version20 : request.Version,
                    VersionPolicy = HttpVersionPolicy.RequestVersionOrLower
                };
                foreach (var header in request.Headers)
                {
                    if (header.Key.Equals("Host", StringComparison.OrdinalIgnoreCase) ||
                        header.Key.Equals("Proxy-Authorization", StringComparison.OrdinalIgnoreCase)) continue;
                    if (target.GetLeftPart(UriPartial.Authority) != source.GetLeftPart(UriPartial.Authority) &&
                        !PublicHeaders.Contains(header.Key)) continue;
                    outbound.Headers.TryAddWithoutValidation(header.Key, header.Value);
                }
                HttpResponseMessage response;
                try { response = await base.SendAsync(outbound, cancellationToken); }
                catch { outbound.Dispose(); throw; }
                if (response.StatusCode is not (HttpStatusCode.MovedPermanently or HttpStatusCode.Found or
                    HttpStatusCode.SeeOther or HttpStatusCode.TemporaryRedirect or HttpStatusCode.PermanentRedirect))
                    return response;
                var location = response.Headers.Location;
                response.Dispose(); outbound.Dispose();
                if (location is null) throw new InvalidOperationException("NUVYLEN_POLICY: Redirect target missing.");
                target = new Uri(target, location);
            }
            throw new InvalidOperationException("NUVYLEN_POLICY: Redirect limit exceeded.");
        }
    }
}

[System.Text.Json.Serialization.JsonSerializable(typeof(Dictionary<string, string>))]
internal partial class HeaderJsonContext : System.Text.Json.Serialization.JsonSerializerContext { }
