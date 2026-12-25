using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Diagnostics;
using System.Runtime;

namespace NOTEMETQ.Spatial.Performance;

/// <summary>
/// Chooses a conservative runtime profile without disabling product features.
/// NOTEMETQ_PERFORMANCE=low|balanced|high can override automatic detection.
/// A per-user performance.json setting takes precedence over automatic detection.
/// </summary>
public static class PerformanceProfile
{
    public static string Current { get; private set; } = "balanced";

    public static void Apply()
    {
        try
        {
            var mode = ReadMode();
            if (mode == "auto") mode = DetectMode();
            Current = mode;

            // Interactive GC keeps UI pauses predictable across all profiles.
            GCSettings.LatencyMode = GCLatencyMode.Interactive;

            using var process = Process.GetCurrentProcess();
            // Keep interactive UI work at normal scheduling priority even in Low mode.
            // Low mode saves GPU/CPU work by reducing rendering and polling instead.
            process.PriorityClass = ProcessPriorityClass.Normal;

            // Keep the process responsive on machines with many cores, without
            // reserving extra worker threads on constrained PCs.
            if (mode == "high")
                ThreadPool.SetMinThreads(Math.Min(Environment.ProcessorCount, 8), 2);
        }
        catch
        {
            // Performance tuning must never prevent the main application from starting.
            Current = "balanced";
        }
    }

    private static string ReadMode()
    {
        var fromEnvironment = Environment.GetEnvironmentVariable("NOTEMETQ_PERFORMANCE");
        if (IsMode(fromEnvironment)) return fromEnvironment!.Trim().ToLowerInvariant();

        try
        {
            var path = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "NOTEMETQ", "performance.json");
            if (File.Exists(path))
            {
                using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(path));
                if (doc.RootElement.TryGetProperty("mode", out var value) &&
                    value.ValueKind == System.Text.Json.JsonValueKind.String)
                {
                    var configured = value.GetString();
                    if (IsMode(configured)) return configured!.Trim().ToLowerInvariant();
                }
            }
        }
        catch { }

        return "auto";
    }

    private static bool IsMode(string? value) =>
        value is not null && new[] { "auto", "low", "balanced", "high" }
            .Contains(value.Trim().ToLowerInvariant());

    private static string DetectMode()
    {
        var memory = GC.GetGCMemoryInfo().TotalAvailableMemoryBytes;
        var cores = Environment.ProcessorCount;
        if (memory > 0 && memory <= 8L * 1024 * 1024 * 1024 || cores <= 4)
            return "low";
        if (memory >= 16L * 1024 * 1024 * 1024 && cores >= 12)
            return "high";
        return "balanced";
    }
}
