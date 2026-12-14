# Player controls

Companion can send remote commands and experimentally launch a Library title on
a selected Kaleidescape player. Controls are disabled by default. An
administrator configures them; once enabled, every active signed-in HA user can
use them. Commands run when clicked and can interrupt playback, put a player in
standby or trigger your theater's existing automation.

Keep HA's built-in Kaleidescape integration for playback observation. Companion
does not replace its media player. The control target and the player recorded by
the Journal are separate settings; choosing a remote target does not change the
recording source.

## Connect and choose a player

You need a movie-capable player reachable from HA on your trusted private LAN.
The local control interface uses TCP port 10000 without transport authentication
or encryption. Keep that interface on the trusted LAN.

1. As an administrator, open **Companion → Advanced → Settings → Playback**.
2. Turn on **Enable playback controls**. Enter the **Kaleidescape Player
   Address**, using a private LAN hostname or IP address. Blank uses the
   **Kaleidescape Server Address**, which itself defaults to
   `my-kaleidescape.local` when blank.
3. Save the connection, then choose **Discover devices**. Discovery reads the
   configured system without waking players; it does not scan your subnet.
4. Select a movie player as the default, then save again.
5. Leave **Allow Library title playback** off until you want to try the separate
   experimental launch workflow below.

Open **Now Playing → Remote**, or add a
[remote dashboard card](dashboard-cards.md). Check the displayed player before
using a command. **Choose Player** changes the target of the current dialog or
card; it does not replace the shared default.

For a small first control check, use a player that is already playing something
you intend to pause. Select **Pause** once, inspect the physical player and HA's
playback observation, then select **Resume** when appropriate. A command result
acknowledges the request; observed player behavior is the confirmation that the
intended action happened. This guide does not report a completed hardware test.

## Use the Now Playing marquee

Open **Companion → Now Playing** for the theater display. The upper-left menu
takes you back to Library or Journal. Administrators can switch between Basic
and Advanced there. With multiple control players, the menu also offers **Choose
Player**.

- **Standby** shows a central **Power On** button. It and the toolbar power
  button send the same wake request. The display waits for the player to
  respond.
- **Ready to Play** has a larger version of the Remote’s circular directional
  pad, with Select in the center. Menu, Back and shortcuts to Covers, Movie
  List, Collections and Search control the player’s on-screen interface. Choose
  **Search** to open a text-entry dialog for that player. When its search field
  appears, type a title and press **Enter**, or use **Send** followed by
  **Done**. The dialog also honors **Send search text while typing** in Now
  Playing options.
- **Playing** shows the movie, its selected Library cover and the live timeline.
  Changing the cover in the Library also updates Now Playing and its dashboard
  card during playback. If the Library cover is missing, Now Playing uses the
  player’s artwork. Replay backs up 15 seconds and updates the timeline from the
  player’s reported position. The middle transport button pauses the movie,
  resumes it when paused, or ends intermission. Expand **Movie information** for
  the complete overview, cast and technical details.
- **Player unavailable** keeps the menu, Remote and Refresh in reach. Refresh
  checks both the playback source and the control connection.

[![Turtle Odyssey playing with cover artwork, elapsed time and transport controls](../../assets/screenshots/now-playing.png)](../../assets/screenshots/now-playing.png)

During playback, the timeline shows your position and the estimated finish time.

### Standby, Ready to Play and search

[![Theater in Standby with the Power On button](../../assets/screenshots/now-playing-standby.png)](../../assets/screenshots/now-playing-standby.png)

Choose **Power On** to wake the selected theater.

[![Ready to Play with the directional pad and player shortcuts](../../assets/screenshots/now-playing-ready.png)](../../assets/screenshots/now-playing-ready.png)

Use the directional pad to navigate the player, or choose **Search** to enter a
title.

[![Search on Theater dialog with a partial movie title](../../assets/screenshots/player-search.png)](../../assets/screenshots/player-search.png)

The dialog sends your search text to the selected player.

The toolbar asks for confirmation before putting the theater in standby during a
movie. Opening the full **Remote** keeps its normal one-click commands.

## Use the remote or launch a title

The remote offers Play selection, Pause, Resume, Stop, Previous/Next chapter,
directions, Select, Back, Kaleidescape menu, Movie covers, Power on and Standby.
It does not automatically wake a player, retry a command or choose a replacement
player when your selected player is unavailable.

[![Theater Remote dialog with power, directional and transport controls](../../assets/screenshots/player-remote.png)](../../assets/screenshots/player-remote.png)

Open **Remote** from the marquee to use the selected theater’s full control
layout.

[![Default and selected-player dashboard remotes with power buttons, direction pads and transport controls](../../assets/screenshots/dashboard-remote.png)](../../assets/screenshots/dashboard-remote.png)

Dashboard remote examples for the default and an explicitly selected player.
Navigation and transport controls are disabled in this captured state.

Library launch also needs an enabled, synced Library and **Allow Library title
playback** enabled by an administrator. Open an available Library version and
choose **Play**. Purchase-only placeholders cannot be launched. Check the target
player in the dialog:

- **Check player** reads its state when it is unknown or starting.
- **Power On** explicitly wakes a player in standby or idle. Readiness checks
  can continue for up to two minutes. A connection reset during wake can defer
  the next read for 30 seconds.
- Once ready, choose **Play** again to launch. Becoming ready does not launch
  the movie automatically.

Companion checks the selected title and player before sending. The Library and
control connections must resolve to the same pinned system address. If it cannot
establish the title namespace, highlight that movie using the native player
interface and check again. It does not guess a title from a similar name.

The player chooses the playable format. Exact edition/format, resume versus
start-over, seeking and audio behavior are not qualified guarantees. A slow
start may be acknowledged before playback can be observed. Launching a title
does not itself create a completed Journal viewing; recording still depends on
the separately configured HA observation source.

## Migrate player actions from 0.6.0-alpha

**Breaking change:** Companion player actions now select the player device from
Home Assistant's built-in Kaleidescape integration. Companion removes its old
player device entries when the integration starts. Automations, scripts and
button helpers that saved one of those old device IDs must be updated; they are
not rewritten automatically. Companion creates a notification and a persistent
Repair with the migration instructions. When HA can identify related loaded
automations or scripts, their entity IDs are listed; templates, invalid or
unloaded configurations, dashboards and external clients may not be detected.
Open the Repair and choose **Fix → Check again** to refresh the list after
updating actions. Where registry information is available, listed automations
and scripts link to their HA editors. A clear scan does not cover every type of
configuration, so review the remaining places below and choose **Dismiss** in
the Repair when finished; this also dismisses the notification.

1. Install and configure HA's built-in Kaleidescape integration for each player
   you want to target, and enable playback controls and discover the same
   players in Companion's **Settings → Playback**.
2. In HA, open each automation, script or button helper using a
   `kaleidescape_companion.player_*` action, `play_movie`, `keyboard_character`,
   `set_player_input` or `open_movie_collection`.
3. In each action's **Player** field, select the corresponding device supplied
   by the built-in Kaleidescape integration. Save the automation, script or
   helper. In YAML, replace the old `data.device_id` with the built-in device's
   ID; leave the action name and any title, version or value unchanged. Find the
   device ID in the built-in device's HA page URL or by selecting the device in
   the editor and switching the action to YAML.
4. If the player is missing or the action is rejected, check that both
   integrations identify the same player and rerun Companion discovery. The
   selected built-in serial must match one discovered movie player.

For example, a play action keeps its other fields:

```yaml
action: kaleidescape_companion.play_movie
data:
  device_id: BUILT_IN_KALEIDESCAPE_DEVICE_ID
  title: A Fictional Film
```

Companion still sends the command using its own control connection; this change
only selects its target. The built-in media-player entity and Companion's
service device remain in place.

## Recover from unavailable or unconfirmed controls

| Symptom                         | What to check                                                                                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No players discovered           | Save the connection first; verify HA can resolve the selected LAN hostname and reach TCP 10000. Discovery is bounded, so a partial result is not proof that a player is absent. |
| Default player offline          | Restore that player or explicitly choose another. Companion retains a known offline default instead of silently replacing it.                                                   |
| Library Play absent or rejected | Check both opt-ins, Library availability, the selected version and whether Library/control addresses identify the same system.                                                  |
| Player still starting           | Use **Check player** after waiting. Do not repeatedly send Power On or Play.                                                                                                    |
| Response lost                   | Use **Check command result**, which checks the same request, before issuing another command.                                                                                    |

If a command may have reached the player but no acknowledgement was received,
Companion marks it unconfirmed and blocks further writes to that player. An
administrator must inspect the actual player, then use **I inspected the
player…** to acknowledge the uncertainty. This permits a new command; it does
not resend the old one or prove that it failed. Do not edit protected command
receipts through Database tools to clear the barrier.

Restarting HA does not replay interrupted commands. To stop new control
requests, disable **Enable playback controls** and save. Disable **Allow Library
title playback** to stop launches while retaining the remote. A command already
accepted by the device can finish after a setting is disabled.

This remains a patched-pyk proof of concept. Automated checks cover fictional
devices and failure paths; real hardware, firmware behavior and native HA
coexistence still need operator qualification. See the
[control reference](../development/playback-controls.md) and
[pyk compatibility requirements](../development/pyk.md) for detailed limits.
