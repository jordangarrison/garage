# Burrow Crew

Run `bun run dev` here and open http://localhost:3211 on the shared screen.
Use a trusted network. The Bun server listens on all interfaces. Phones on
the same Wi-Fi scan the room QR or open the LAN address and enter the code.
If automatic address selection picks another adapter, open the game on the
computer using its Wi-Fi IPv4 address instead of localhost.

The host tab runs the mine and saves a checkpoint in session storage. By default,
players 1 and 2 use the keyboard and phones join as players 3 through 12.

## Campfire Island

Pick **Switch game → Campfire Island** on the shared screen. Each phone shows
the action near its camper. Keyboard players use WASD and Space or the arrow
keys and Enter. Campers can explore independently. The TV splits into up
to four views and reunites nearby groups. Colored dots on the small map
show campers. Flashing marks show objectives.

Tap near a tree or rock to gather shared supplies. Each spot takes a minute
to recover. On open grass, tap Craft, choose a direction, then tap again.
Up builds a cabin, right a lamp, down a fence and left flowers. Tap Pack
on a building to recover supplies. Tap Craft twice to cancel.

Pip is lost at sea. Follow the gold arrows to build the bridge. The puppy
leads to the missing lamp. Forge a pickaxe to cut crystals for its lens.
Plant carrots near camp and water them or wait for them to grow. Tap Fish
at the shore and tap again when the exclamation mark appears. The dock
doubles the catch. Cook a carrot and fish at the fire. Use logs and shells
at the dock to launch boats. Walk into southern waters to sail.

Dive for pearls to power the lamp. Ring the bells and light the lighthouse
to guide Pip home. Feed the animals and cook dinner for his welcome party.
Each star hunt hides one star in each region. More sparks around your
camper mean you are getting closer. Tap Unearth to collect a star. Finding
all five starts another hunt. The book at camp opens the shared scrapbook.

The shared screen saves one island per browser profile and origin in local
storage. Each port has its own save. The tab remembers the game on reload.
Campers start back at camp. Supplies, crops and discoveries persist.

## Local releases

On Linux with user systemd, run these commands from this directory.

1. Use `bun run dev` on 3211 for edits. File changes restart only this server.
2. Run `bun run stage` to check the app and compile a standalone server.
   Play the candidate on http://localhost:3212 and test the phone link.
3. Run the printed `bun run promote <digest>` command to serve that same
   binary on http://localhost:3210. It checks the staged digest and refuses
   to take over an unmanaged listener. Stop a legacy server between games
   before the first promotion. Subsequent promotions check for open rooms.
4. To update during a session, append `--resume` to the promotion command.
   This briefly disconnects players. Keep the shared tab open. It reloads
   into the same mode and starts the current mine again with its starting
   score and three hearts. Completed rescues and the win screen survive.
   Phones look for the same host for two minutes and request their old seats.
   Scan again if needed. The browser may require a gesture for fullscreen.

The play and candidate units are transient user services. They restart on
failure during the user session. They do not start at boot. Binaries stay in
`$XDG_STATE_HOME/burrow-crew` (default `~/.local/state/burrow-crew`).
If the new play server fails its startup check, promotion tries the prior
binary. Closing the host tab or clearing its storage ends the session.

## Start the live game at boot on NixOS

After the first promotion, install the launcher from this directory.

```sh
install -Dm644 burrow-crew-boot.service ~/.config/systemd/user/burrow-crew-boot.service
systemctl --user daemon-reload
systemctl --user enable --now burrow-crew-boot.service
```

For startup before login, enable lingering for the game account with
`loginctl enable-linger "$USER"`. The launcher skips an already running
game. It starts only the last promoted binary. Promotion still manages
the play unit and checks for active rooms. Configure Wi-Fi access on the
host for trusted networks only.

## TV mode

Connect the laptop to the TV. Select TV mode before scanning to give
the first phone Player 1. The browser requests fullscreen and shows a
larger QR code. Up to twelve phones can play. The lowest numbered phone
can start, pause and resume. Any phone can choose the next mine or retry. When the last phone
leaves, the simulation waits for another phone.

When a phone leaves, the room holds its player number and color for the
same browser. A new phone gets an unused number. Select **Free P3** on
the shared screen to make an absent Player 3’s number available to another
phone. Freeing the number does not reset the original player’s hearts.
Reservations last until the room closes or the host releases them.

Exit TV mode keeps the room, score and connected phones. A keyboard
seat occupied by a phone becomes available when that phone leaves.

## Playing

Dig by moving. Aim down a tunnel and hold Space, Enter or Pump. Purple
slimes take longer to pop. Each mine has an orange hunter. It follows
the shortest open tunnel to a reachable miner and can turn corners as you
dig. It patrols when no one is reachable and ignores safe or shielded miners. Green slimes move faster. Two players can pump
the same slime together. Collect a lightning bolt for eight seconds of
double pump power, double hose reach and protection for the whole crew.

Dig up to the grass to rest or cross the mine. Monsters cannot reach the
surface. After the crew loses a heart, collect the red heart under the
safe zone sign to give one life to the player with the fewest hearts. This can revive a teammate. It appears once per attempt.

With two or more players, one miner can inflate a purple slime and
hold it still. A teammate must pump it at the same time to finish the pop,
even during a double-pump boost. This rule ends when the animal appears.

Bring the whole crew to the animal. Follow a teammate’s tunnel at your own
pace. A check mark replaces your player number when you arrive safely.
Guards cannot hurt you there. Connected phones count immediately. Keyboard
players count after their first input in the mine. Disconnecting a phone
removes it from the required crew. The host remembers the hearts and
rescue status of a returning controller for this attempt. A room cookie
identifies the browser at the same server address, even after a seat change.
Another browser or a different address has a separate cookie.

The first safe arrival starts a 20-second grace period in multiplayer.
Each full second after that cuts 25 points from the 500-point rescue bonus.
When the bonus reaches zero, the crew can finish one miner short. At least
one miner must reach the animal. Pausing stops the clock. Solo rescues have
no time limit.

Clear the slimes in each of ten mines, then reach the animal while avoiding
two guards. Each player starts with three hearts. If you lose all three,
your teammates keep playing. Only the last player going out ends the attempt.
Everyone returns with three hearts on a retry or a new mine. Retry restores the
score at the start of that mine. Next mine keeps the crew and its score.
After a loss, Next mine skips the rescue and drops points earned in that
attempt. The final mine only offers retry after a loss. Play again starts
a new campaign after the last rescue.

After contact, the crew has 220 ms to start pumping the slime
before the miner loses a heart. A teammate can make the save too.

For cellular play, connect the laptop and phone to the same tailnet.
Choose Tailscale under Phone players and scan the QR code or share the
link below it. The phone needs access to the selected server port on the host.
The app checks for a Tailscale IPv4 adapter every five seconds.

On a phone, the controller locks to horizontal layout (even when a phone’s
portrait orientation lock is on). Touch anywhere on the left and drag to
steer. The stick follows long swipes. Hold anywhere on the right to pump
while aiming with the left. Lift each thumb separately to release its
control. The play surface captures touch gestures so using both thumbs
does not scroll or zoom the page.

The simulation checks input every 20 ms. Miners cross an open cell in
200 ms and take longer to dig new rock: 280 ms in topsoil, 400 ms in
layered clay, 560 ms in deep bedrock, and 720 ms through granite boulders.
Most slimes move in 480 ms; green slimes take 300 ms. Reverse during a
step to double back, or briefly steer across the current path to turn at
the next cell.

Connected phones request a screen wake lock when visible. HTTP links use
a muted looping status light when the API is unavailable. Power saving
and browser policies can still let the screen sleep.
