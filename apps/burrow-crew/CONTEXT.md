# Burrow Crew

Run `bun run dev` here and open http://localhost:3210 on the shared screen.
Use a trusted network. The Bun server listens on all interfaces. Phones on
the same Wi-Fi scan the room QR or open the LAN address and enter the code.
If automatic address selection picks another adapter, open the game on the
computer using its Wi-Fi IPv4 address instead of localhost.

The host tab runs the mine. Refreshing it closes the room. The server relays
only controller inputs. Slots 1 and 2 use keyboard controls. Slots 3 through
7 belong to phones and are freed on disconnect.

Dig by moving. Aim down a tunnel and hold Space, Enter or Pump. Purple
slimes take longer to pop. Green slimes move faster. Two players can pump
the same slime together. Collect a lightning bolt for eight seconds of
double pumping power for the whole crew.

Clear the slimes in each of ten mines, then reach the animal while avoiding
two guards. Each mine starts with three shared hearts. Retry restores the
score at the start of that mine. Next mine keeps the crew and its score.
Play again starts a new campaign after the last rescue.

After contact, the crew has 220 ms to start pumping the slime
before the miner loses a heart. A teammate can make the save too.

For cellular play, connect the laptop and phone to the same tailnet.
Choose Tailscale under Phone players and scan the QR code or share the
link below it. The phone needs access to TCP port 3210 on the host.
The app checks for a Tailscale IPv4 adapter every five seconds.

On a phone, touch anywhere on the left and drag to steer. The stick follows
long swipes. Hold anywhere on the right to pump while aiming with the left.
Lift each thumb separately to release its control. The play surface captures
touch gestures so using both thumbs does not scroll or zoom the page.

The simulation checks input every 20 ms. Miners cross a cell in 200 ms
and most slimes in 480 ms. Green slimes take 300 ms. Reverse during a step to double back, or briefly
steer across the current path to turn at the next cell.
