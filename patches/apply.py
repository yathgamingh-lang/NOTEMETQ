from pathlib import Path
import shutil
root = Path('source/NOTEMETQ')

def replace(path, old, new):
    p = root / path
    s = p.read_text(encoding='utf-8')
    if old not in s:
        raise SystemExit(f'Expected source section not found: {path}')
    p.write_text(s.replace(old, new, 1), encoding='utf-8')

app = root / 'src/NOTEMETQ.Spatial/App.cs'
s = app.read_text(encoding='utf-8')
if 'using NOTEMETQ.Spatial.Identity;' not in s:
    s = s.replace('using NOTEMETQ.Shell.Render;', 'using NOTEMETQ.Shell.Render;\nusing NOTEMETQ.Spatial.Identity;', 1)
if 'using Screen = NOTEMETQ.Shell.Screen;' not in s:
    s = s.replace('using NOTEMETQ.Shell;', 'using NOTEMETQ.Shell;\nusing Screen = NOTEMETQ.Shell.Screen;', 1)
old_main = '''    public static int Main(string[] args)
    {
        if (args.Any(a => !a.StartsWith('-'))) AttachConsole(-1);
        try { return App.Run(args); } catch (TimeoutException) when (args.Any(a => !a.StartsWith('-'))) { Console.WriteLine("The prototype isn't answering yet."); return 3; } catch (Exception e) { Log.Error("fatal", e); return 1; } finally { Log.Finish(); }
    }'''
new_main = '''    public static int Main(string[] args)
    {
        if (args.Any(a => !a.StartsWith('-'))) AttachConsole(-1);
        try
        {
            // The first interactive launch must finish the personal card before the assistant opens.
            // Existing command-line control calls remain non-interactive and unchanged.
            if (!args.Any(a => !a.StartsWith('-')) && !CardWizard.EnsureCreated()) return 0;
            return App.Run(args);
        }
        catch (TimeoutException) when (args.Any(a => !a.StartsWith('-'))) { Console.WriteLine("The prototype isn't answering yet."); return 3; }
        catch (Exception e) { Log.Error("fatal", e); return 1; }
        finally { Log.Finish(); }
    }'''
if old_main not in s:
    raise SystemExit('Expected Windows application entry point not found.')
app.write_text(s.replace(old_main, new_main, 1), encoding='utf-8')

replace('src/NOTEMETQ.Spatial/NOTEMETQ.Spatial.csproj',
        '<OutputType>WinExe</OutputType>',
        '<OutputType>WinExe</OutputType>\n    <UseWindowsForms>true</UseWindowsForms>')
replace('src/NOTEMETQ.Spatial/NOTEMETQ.Spatial.csproj',
        '<PackageReference Include="Vortice.XAudio2" Version="3.*" />',
        '<PackageReference Include="Vortice.XAudio2" Version="3.*" />\n    <PackageReference Include="QRCoder" Version="1.*" />')
replace('Directory.Build.props',
        '<Company>PROJECT NOTEMETQ</Company>',
        '<Company>NOTQSHO</Company>\n    <Authors>Yatharth Shrivastava (NOTEMETQ)</Authors>\n    <Copyright>© 2026 NOTQSHO. All rights reserved.</Copyright>')
replace('src/NOTEMETQ.Control/Setup.cs',
        'Put(Text("This is a fan-named project. It is not connected with, or approved by, the makers of any anime, film or game.", 15, Mist).Gap(t: 24)); return Task.CompletedTask;',
        'Put(Row("Developer", null, Text("Yatharth Shrivastava (NOTEMETQ)", 16, Mist)), Row("Organization", null, Text("NOTQSHO", 16, Mist)), Text("Your personal identity card is created on first launch and stored on this PC. The QR on its back opens its digital version on the NOTEMETQ website.", 15, Mist).Gap(t: 24)); return Task.CompletedTask;')
replace('src/NOTEMETQ.Setup/Setup.cs',
        '[assembly: AssemblyProduct("NOTEMETQ")]',
        '[assembly: AssemblyProduct("NOTEMETQ")]\n[assembly: AssemblyCompany("NOTQSHO")]\n[assembly: AssemblyCopyright("© 2026 NOTQSHO. All rights reserved.")]')
readme = root / 'README.md'
text = readme.read_text(encoding='utf-8')
if '## Personal identity card' not in text:
    text += '''\n\n## Personal identity card\n\nOn the first interactive launch, NOTEMETQ asks you to create a personal card with your name, age, hobby, school or institution, and zodiac sign. The reverse side captures a hand-drawn signature and creates a QR code that opens the matching digital card on the official NOTEMETQ website. You can print both sides before continuing into the existing assistant. The card is stored locally at %LOCALAPPDATA%\\NOTEMETQ\\identity-card.json; its QR encodes the card details and signature in the link, so anyone who scans or receives that link can view them.\n\n**Developer:** Yatharth Shrivastava (NOTEMETQ)  \n**Organization:** NOTQSHO\n'''
    readme.write_text(text, encoding='utf-8')
card_target = root / 'src/NOTEMETQ.Spatial/Identity/CardWizard.cs'
card_target.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(Path('patches/CardWizard.cs'), card_target)
print('Applied NOTEMETQ branding and first-launch card wizard patches.')

# Apply adaptive runtime tuning to the Windows application.
performance_source = Path("patches/PerformanceProfile.cs")
performance_target = root / "src/NOTEMETQ.Spatial/Performance/PerformanceProfile.cs"
performance_target.parent.mkdir(parents=True, exist_ok=True)
shutil.copy2(performance_source, performance_target)

app = root / "src/NOTEMETQ.Spatial/App.cs"
app_text = app.read_text(encoding="utf-8")
if "using NOTEMETQ.Spatial.Performance;" not in app_text:
    app_text = app_text.replace("using NOTEMETQ.Spatial.Identity;", "using NOTEMETQ.Spatial.Identity;\nusing NOTEMETQ.Spatial.Performance;", 1)
if "PerformanceProfile.Apply();" not in app_text:
    app_text = app_text.replace(
        "if (!args.Any(a => !a.StartsWith('-')) && !CardWizard.EnsureCreated()) return 0;",
        "PerformanceProfile.Apply();\n            if (!args.Any(a => !a.StartsWith('-')) && !CardWizard.EnsureCreated()) return 0;",
        1
    )
if "using NOTEMETQ.Spatial.Performance;" not in app_text or "PerformanceProfile.Apply();" not in app_text:
    raise SystemExit("Adaptive performance startup hook could not be applied safely.")
app_text = app_text.replace(
    "Priority = ThreadPriority.AboveNormal",
    'Priority = PerformanceProfile.Current == "low" ? ThreadPriority.Normal : ThreadPriority.AboveNormal',
    1
)
if "PerformanceProfile.Current == \"low\" ? ThreadPriority.Normal" not in app_text:
    raise SystemExit("Adaptive render-thread priority could not be applied safely.")
app.write_text(app_text, encoding="utf-8")
