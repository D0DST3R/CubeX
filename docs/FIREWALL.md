# Built-in Firewall & Network Guide

CubeX includes a **built-in launcher-level firewall** for every local server. You can find it in **Server Panel -> Network**.

## How It Works

Unlike Windows Defender Firewall or router port forwarding, the CubeX firewall runs **inside the launcher itself** as a lightweight local TCP/UDP filter and forwarder, configured per server in `firewall.json` inside the server folder.

- **Important**: CubeX's built-in firewall controls which connections the launcher allows or blocks on the configured ports. To make your server reachable from the **public internet**, you still need either:
  - Port forwarding on your router (for your server port, default `25565`), or
  - A virtual LAN tool (such as Radmin VPN, ZeroTier, Tailscale, or Hamachi) if you are playing with friends over a tunnel.
- On the **same local network (LAN)**, friends can connect using the **Local LAN Address** shown in the Network tab (CubeX automatically filters out virtual VPN adapters to display your real LAN IPv4 address).

## Settings in the Network Tab

### 1. Firewall Status & Default Policy
- **Enable / Disable Firewall**: Turns the launcher's built-in filter on or off for this server.
- **Default Policy**:
  - **Allow** (`allow`): All IPs are allowed unless explicitly blocked in IP Rules.
  - **Block** (`block`): All IPs are blocked unless explicitly allowed in IP Rules (whitelist mode).

### 2. Port Rules
Each rule defines a port handled by the launcher firewall:
- **Port**: The port number (for example, `25565` for Minecraft Java, or `19132` for Geyser/Bedrock, or `24454` for Simple Voice Chat).
- **Protocol**: `TCP`, `UDP`, or `TCP/UDP`.
- **State**: **Open** or **Closed** toggle. Closing a port blocks traffic on that port without deleting the rule.
- **Note**: Optional label to remember what the port is used for.

### 3. IP Rules
Filter specific IP addresses:
- **Allow**: Permits connections from the given IP (useful when Default Policy is `Block`).
- **Block**: Drops connections from the given IP (useful when Default Policy is `Allow`).
- **Note**: Optional label (e.g. friend's name or reason).

### 4. Live Traffic & Event Log
The Network tab shows:
- **Allowed / Blocked counters**: Number of connections permitted or rejected while the server is running.
- **Recent Events**: Timestamped log of allowed and blocked connection attempts.
