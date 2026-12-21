# Burrow Crew

Run `bun run dev` here and open http://localhost:3210 on the shared screen.
Use a trusted network. The Bun server listens on all interfaces. Phones on
the same Wi-Fi scan the room QR or open the LAN address and enter the code.
If automatic address selection picks another adapter, open the game on the
computer using its Wi-Fi IPv4 address instead of localhost.

The host tab runs the mine. Refreshing it closes the room. The server relays
only controller inputs. Slots 1 and 2 use keyboard controls. Slots 3 through
7 belong to phones and are freed on disconnect.

Dig by moving. Aim down a tunnel and hold Space, Enter or Pump. Purple slimes take longer. Two players can pump the same slime together. The crew shares
three hearts. Clear the mine to unlock a bonus rescue, then reach the panda.

After contact, the crew has 220 ms to start pumping the slime
before the miner loses a heart. A teammate can make the save too.

For cellular play, connect the laptop and phone to the same tailnet.
Choose Tailscale under Phone players and scan the QR code or share the
link below it. The phone needs access to TCP port 3210 on the host.
The app checks for a Tailscale IPv4 adapter every five seconds.

On a phone, touch anywhere on the left and drag to steer. The stick follows
long swipes. Hold anywhere on the right to pump while aiming with the left.
Lift each thumb separately to release its control.

The simulation checks input every 20 ms. Miners cross a cell in 200 ms
and slimes in 480 ms. Reverse during a step to double back, or briefly
steer across the current path to turn at the next cell.
