# A8 Reef Light for Home Assistant

Control A8 Pro II Max reef lights from Home Assistant over your own network. The lights keep their original firmware, and the phone app keeps working.

![The lights page with example data](docs/lights-page.png)

> **Unofficial, and use at your own risk.** This project is not connected to the maker of the lights. Lighting mistakes can harm corals. Watch the tank after each change.

## What it does

- Shows live levels, temperature, clock and online state for each light.
- Edits the 24-hour schedule for all 8 channels. The schedule is stored on the light, so it keeps running without Home Assistant.
- Raises or lowers one color, or all of them, in proportion with a single slider, and compares the schedule with any backup.
- Optional: shows the watts of all lights together, if their outlets measure power.
- Can show your edits on the lights while you work, before you save.
- Runs temporary effects: clouds, thunder, feeding, night feeding, moonlight and more.
- Offers acclimation, moon sync with a low and a high level, group control and named backups.
- Can correct the light's clock and put back a schedule the light has lost. Both are off until you turn them on.
- Comes with its own dashboard cards.

![The schedule editor with example data](docs/schedule-editor.png)

## Supported lights

Only lights that report the model `A8PRO6` have been tested. Other models may use a different format, and the integration then refuses to add them.

To check yours, open `http://<address of the light>/?read=config` in a browser. This only reads. A supported light returns one long line ending in `A8PRO6`.

## Install

You need Home Assistant 2026.12 or later. It was tested on 2026.12.3, and earlier versions are untested. No MQTT broker is needed.

1. In your router, reserve a fixed address for each light.
2. Open the address above for each light and save the line it returns. That is your copy of the original settings.
3. Install the files in one of these ways:
   - **HACS:** open the three-dot menu, choose **Custom repositories**, add this repository as an **Integration**, then download it.
   - **By hand:** copy `custom_components/a8_reef` into the `custom_components` folder of your Home Assistant configuration.
4. Restart Home Assistant and reload your browser with Ctrl+Shift+R.
5. Go to **Settings, Devices & services, Add integration** and choose **A8 Reef Light**. Enter the address and a name. Adding a light only reads from it.
6. Edit a dashboard, choose **Add card**, and pick **A8 reef lights**.

```yaml
type: custom:a8-reef-card
```

Manual levels and effects are off until you allow them under **Configure** on the light. Try one light before adding the rest.

**Optional watts card:** if your outlets measure power and Home Assistant has a sensor for it, open **Configure** on each light and pick the power sensor of its outlet. If several lights share an outlet, pick the same sensor for each of them. It is counted once. Without a power sensor the card stays hidden, and everything else works the same.

## What has been tested

| Function | On a real light |
| --- | --- |
| Read, save a schedule, set the clock, restart | Yes |
| Manual levels and effects | Yes |
| Moon sync | Saving yes, the automatic steps through the month not yet |
| Automatic repair of the clock or a lost schedule | Simulated lights only |
| Showing edits live on the lights | Yes |
| Watts of all lights | Yes |
| Raising the whole schedule above 100% | Simulated lights only |
| Change to or from daylight saving time | No |

## Good to know

- The light has no password. Anyone on the same network can control it, so never forward its port 80 to the internet.
- The last save wins, whether it comes from the phone app or Home Assistant.
- Don't run this next to another integration for the same lights.
- Correcting a wrong time zone restarts the light.
- Please remove the light's ID, the fourth value from the end, before posting its settings in an issue.

## Remove

Turn off moon sync, stop acclimation and restore the backup **First read** on each light. Then remove the lights under **Devices & services** and uninstall the files.

## Changes

See [CHANGELOG.md](CHANGELOG.md).

## Credits

The local commands come from [AiPai Studio](https://github.com/xsiimonox/aipai-reef-studio) by xsiimonox, which is based on [AIPAI Aquarium Light](https://github.com/markosharknz1/ha-aipai-light) by markosharknz1. Both are MIT licensed and support more models.

This integration was written with the help of Claude, an AI assistant.

## License

[MIT](LICENSE)
