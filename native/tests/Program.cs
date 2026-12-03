using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using N_m3u8DL_RE.Common.Util;

if (args[0] == "certificate")
{
    using var rsa = RSA.Create(2048);
    var request = new CertificateRequest("CN=localhost", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
    var san = new SubjectAlternativeNameBuilder();
    san.AddDnsName("localhost"); san.AddIpAddress(IPAddress.Loopback);
    request.CertificateExtensions.Add(san.Build());
    using var cert = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow.AddDays(1));
    File.WriteAllText(Path.Combine(args[1], "cert.pem"), cert.ExportCertificatePem());
    File.WriteAllText(Path.Combine(args[1], "key.pem"), rsa.ExportPkcs8PrivateKeyPem());
    return 0;
}
if (args[0] == "addresses")
{
    Console.WriteLine(JsonSerializer.Serialize(args.Skip(1).Select(ip => new { ip, allowed = NuvylenNetworkPolicy.IsPublic(IPAddress.Parse(ip)) })));
    return 0;
}
if (args[0] == "resolve")
{
    var result = new List<object>();
    foreach (var host in args.Skip(1))
    {
        try
        {
            var addresses = await NuvylenNetworkPolicy.Addresses(host, CancellationToken.None);
            result.Add(new { host, allowed = true, addresses = addresses.Select(ip => ip.ToString()).ToArray() });
        }
        catch { result.Add(new { host, allowed = false }); }
    }
    Console.WriteLine(JsonSerializer.Serialize(result));
    return 0;
}
try
{
    var handler = new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false };
    using var client = new HttpClient(NuvylenNetworkPolicy.Create(handler)) { Timeout = TimeSpan.FromSeconds(10) };
    using var request = new HttpRequestMessage(HttpMethod.Get, args[1]);
    foreach (var pair in NuvylenNetworkPolicy.ReadHeaders())
        request.Headers.TryAddWithoutValidation(pair.Key, pair.Value);
    using var response = await client.SendAsync(request);
    Console.WriteLine(JsonSerializer.Serialize(new { status = (int)response.StatusCode, body = await response.Content.ReadAsStringAsync() }));
    return 0;
}
catch (Exception error)
{
    Console.WriteLine(JsonSerializer.Serialize(new { blocked = true, error = error.ToString() }));
    return 2;
}
