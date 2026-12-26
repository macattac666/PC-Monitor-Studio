# PC Monitor Studio

**PC monitor for mobile phones – make your own free PC monitor.**

Turn an old Android phone into a hardware display for your Windows PC: CPU, GPU, RAM, temperatures,
FPS, average FPS and 1% low. The phone is connected with a USB cable, so no IP address or network is needed.

![The display on the phone](docs/display.png)

You design the display on the PC in **PC Monitor Studio**: drag and resize boxes, choose sensors, themes,
fonts and a background image. The phone updates when you save.

![PC Monitor Studio](docs/studio.png)

The themes with a picture:

![Seven themes: Anime, FPS, RPG, Pink anime, Soldier, Knight and Racing](docs/themes.jpg)

## Features

- **Boxes:** value, gauge, bar, graph, text and clock, for any sensor LibreHardwareMonitor can read
- **FPS:** current, average and 1% low from RivaTuner Statistics Server (RTSS)
- **Themes:** fourteen built in, seven of them with a picture, plus your own with colours, fonts and background image
- **Any phone:** the app reports its exact usable screen area. There is also a searchable list of nearly
  1,400 Android phones and tablets, and you can type in a size of your own
- **Landscape and portrait:** the boxes are rearranged and the phone turns by itself
- **English and Swedish:** Studio follows Windows, or choose the language under *Settings*
- **USB first, Wi-Fi as fallback:** reconnects by itself after a replug, reboot or sleep

## What you need

- Windows 10 or 11
- An Android phone with Android 8.0 or later
- [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor/releases) for the sensors
- [RTSS](https://www.guru3d.com/download/rtss-rivatuner-statistics-server-download/) for FPS (optional)
- `adb` from [Android platform-tools](https://developer.android.com/tools/releases/platform-tools)

The app and Studio are ready to download under [**Releases**](https://github.com/macattac666/PC-Monitor-Studio/releases/latest). You don't need to install .NET.

## Getting started

### 1. LibreHardwareMonitor

Run it as administrator (otherwise many sensors are missing) and turn on **Options → Remote Web Server → Run**.
Keep port 8085.

Studio can also read the sensors itself, so that LibreHardwareMonitor doesn't have to run and take up memory. It does so when
Studio runs as administrator and the [PawnIO](https://pawnio.eu/) driver, which LibreHardwareMonitor offers to install, is there. The status bar
then says *Sensors* instead of *LibreHardwareMonitor*. Otherwise Studio reads LibreHardwareMonitor's web server.

### 2. PC Monitor Studio

Download `PCMonitorStudio-….zip` from [Releases](https://github.com/macattac666/PC-Monitor-Studio/releases/latest), extract the whole folder to where you want to keep it, and
start `PCMonitorStudio.exe`. The program has no code signature, so Windows may warn about an unknown publisher: choose
**More info → Run anyway** if you trust it. You can compare the download with `SHA256SUMS.txt`.

The editor opens and an icon appears in the system tray. Right-click it and choose **Start with Windows**
to start Studio when you log in.

### 3. The phone

1. On the phone, enable **Developer options** (tap *Build number* seven times) and turn on **USB debugging**.
2. Connect the cable and accept the prompt. Tick **Always allow from this computer**.
3. Download `PCMonitor-….apk` from the same page and install it, either by opening it on the phone or from the PC:

```powershell
adb install PCMonitor-1.2.apk
```

### 4. Keep the USB connection alive

The phone reaches the PC through `adb reverse`, which is lost whenever the cable is unplugged. This installs a
small hidden scheduled task for your user that puts it back within seconds. Run it in the extracted Studio folder:

```powershell
powershell -ExecutionPolicy Bypass -File .\adb-watcher\Install-Watcher.ps1
```

Remove it again with `Uninstall-Watcher.ps1`. If `adb` isn't on your PATH, put `adb.exe`, `AdbWinApi.dll` and
`AdbWinUsbApi.dll` in the `adb-watcher` folder before installing.

Now start the app on the phone.

## Wi-Fi fallback

When the cable is unplugged the app switches to Wi-Fi. It learns the PC's address from Studio while USB is connected, so
there is nothing to set up. If the router gives the PC a new address while the phone is on Wi-Fi, connect the cable for a
moment. You can also long-press anywhere in the app and type an address, for example `192.168.1.20`.

The phone and the PC must be on the same network, and Windows must allow Studio through the firewall on private networks.

## If something doesn't work

| Problem | Check |
|---|---|
| The phone says *No signal* | Is Studio or LibreHardwareMonitor running? Does `adb reverse --list` show ports 8085 and 8086? The watcher's log is `%LOCALAPPDATA%\AdbReverseWatcher\watcher.log` |
| `adb devices` says *unauthorized* | Unlock the phone and accept the USB debugging prompt |
| All values are "–" | Is LibreHardwareMonitor's web server on, at port 8085? Not needed when the status bar says *Sensors* |
| GPU hotspot is "–" on an RTX 50 card | LibreHardwareMonitor 0.9.6 and older can't read it, but Studio can when it reads the sensors itself. Otherwise use a newer release, or until there is one, a [nightly build](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor#nightly-builds) (a test version). Tested on an RTX 5080. |
| FPS is "–" | RTSS must be running while you play, and started before the game |

## How it works

```
sensors, read directly or
LibreHardwareMonitor :8085 ─┐
                            ├─ PC Monitor Studio :8086 ── adb reverse (USB) or Wi-Fi ── phone app
RTSS shared memory ─────────┘
```

- `app/` – the Android app (Kotlin). It shows Studio's display page. If only LibreHardwareMonitor answers, it
  shows a simple built-in dashboard instead.
- `studio/` – PC Monitor Studio (.NET 10, with LibreHardwareMonitorLib for the sensors). The editor and the phone share `wwwroot/render.js`.
- `adb-watcher/` – the scheduled task that keeps `adb reverse` in place.

1% low is the frame rate at the 99th percentile of frame times over the chosen time window (one minute by default).

Your layout, background and own phones are saved in `%APPDATA%\PCMonitor`. When you change the screen size, the
old layout is kept in `backups` there. To try things out without touching them, run a second copy:

```powershell
.\PCMonitorStudio.exe --port 8096 --data C:\temp\pcmonitor
```

Add `--sensors web` to use LibreHardwareMonitor's web server even when Studio could read the sensors itself.

## Building it yourself

You need the [.NET 10 SDK](https://dotnet.microsoft.com/download/dotnet/10.0), JDK 17 and the Android SDK (Android Studio
includes the last two).

```powershell
dotnet publish studio -c Release -o dist/PCMonitorStudio
```

```powershell
.\gradlew.bat installDebug
```

If Gradle can't find the Android SDK, open the folder once in Android Studio, or set `ANDROID_HOME`. An app you build has
another signature than the one under Releases, so uninstall one before installing the other.

`release.ps1` builds the files for a release. It needs a signing key, see [`app/build.gradle.kts`](app/build.gradle.kts).

## Security

Studio listens on all network interfaces so that the Wi-Fi fallback works. Other devices on your network can see
the display page and its values, but not open the editor or change anything. There is no encryption or login, so
use it on a network you trust. For USB only, block Studio in Windows Firewall.

## Adding a phone to the list

Add a line to [`studio/wwwroot/devices.json`](studio/wwwroot/devices.json) with the size in portrait:

```json
{"brand": "Google", "name": "Google Pixel 8", "year": 2023, "w": 1080, "h": 2400, "src": "manual"},
```

## Translating

The editor's texts are in [`studio/wwwroot/i18n.js`](studio/wwwroot/i18n.js), with the English text as the key. To add
a language, add it there, in `LANGS` in `render.js`, in `studio/Lang.cs` and in the language list in `editor.js`. Texts
that are missing are shown in English.

## License

[MIT](LICENSE), except for the phone list, which is CC BY-SA 4.0, and four AI-generated theme pictures. See [THIRD_PARTY.md](THIRD_PARTY.md).
