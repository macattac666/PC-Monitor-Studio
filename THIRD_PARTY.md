# Third-party material

**Phone list** – `studio/wwwroot/devices.json`. Not covered by the MIT license. Names, release years and
screen sizes were collected in December 2026, checked against each other and edited. The `src` field says
where the size of each phone comes from:

| `src` | Source | License |
|---|---|---|
| `lineageos` | [LineageOS wiki](https://wiki.lineageos.org/devices/) by the LineageOS project | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `wikipedia` | The phones' articles on [English Wikipedia](https://en.wikipedia.org/wiki/Category:Android_(operating_system)_devices) by its contributors | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `manual` | Added or corrected by hand | – |

The list as a whole is available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).

**Theme pictures** – `studio/wwwroot/backgrounds/`. `pink.jpg`, `soldier.jpg`, `knight.jpg` and `racing.jpg` were generated
with Grok, an AI service by xAI, and cropped for this project. They are not covered by the MIT license. The people, the car and
the "Velocity Performance" brand in them are fictional and have no connection to any real person or company.
`anime.jpg`, `fps.jpg` and `rpg.jpg` were drawn with code for this project and are covered by the MIT license.

**Gradle wrapper** – `gradlew`, `gradlew.bat`, `gradle/wrapper/gradle-wrapper.jar`: [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0).

**Included in the downloads under Releases:** the [.NET 10 runtime](https://github.com/dotnet/runtime), ASP.NET Core and
Windows Forms in `PCMonitorStudio.exe` ([MIT](https://github.com/dotnet/runtime/blob/main/LICENSE.TXT), © .NET Foundation and
Contributors, with [third-party notices](https://github.com/dotnet/runtime/blob/main/THIRD-PARTY-NOTICES.TXT)), and the
[Kotlin](https://kotlinlang.org/) standard library in the app ([Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0)).

`PCMonitorStudio.exe` also contains these unmodified libraries, which read the sensors. The source code is at the links:

| Library | License |
|---|---|
| [LibreHardwareMonitorLib](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) | [MPL 2.0](https://www.mozilla.org/MPL/2.0/) |
| [BlackSharp.Core](https://github.com/Blacktempel/BlackSharp), [BlackSharp.Driver](https://github.com/Blacktempel/BlackSharp.Driver), [BlackSharp.Hardware](https://github.com/Blacktempel/BlackSharp.Hardware) | MPL 2.0 |
| [HidSharp](https://software.seekye.com/hidsharp) | Apache License 2.0 |
| [Mono.Posix](https://github.com/mono/mono.posix) and Microsoft's System.* packages | MIT |

**Used at run time, not included:** the LibreHardwareMonitor program, the PawnIO driver,
RivaTuner Statistics Server and Android platform-tools (adb). They have their own licenses. Phone and company
names are trademarks of their owners; this project is not affiliated with them.
