# go back

[/viewer.html?file=%2Fbash%2Fsocket%2FREADME.md](/viewer.html?file=%2Fbash%2Fsocket%2FREADME.md)

theory: [/viewer.html?file=%2Fbash%2Fsocket%2FWORKING_WITH_SOCKETS.md](/viewer.html?file=%2Fbash%2Fsocket%2FWORKING_WITH_SOCKETS.md) section "Socket on demand"

node server + daemon (e.g. rust) on demand, design notes: [/viewer.html?file=%2Fbash%2Fsocket%2Fsocket_on_demand%2FNODE_AND_SERVER_WITH_SOCKET_ON_DEMAND.md](/viewer.html?file=%2Fbash%2Fsocket%2Fsocket_on_demand%2FNODE_AND_SERVER_WITH_SOCKET_ON_DEMAND.md)

reusable library (`onDemandSocket.ts`) + demo of server and process: [/viewer.html?file=%2Fbash%2Fsocket%2Fsocket_on_demand%2FSERVER_AND_PROCESS.md](/viewer.html?file=%2Fbash%2Fsocket%2Fsocket_on_demand%2FSERVER_AND_PROCESS.md)

# mental model - livecycle

Opposite to the broker from parent directory: here nothing has to be started upfront.

- `send.sh` (client) pipes stdin to the socket. Server already running: it just connects and sends.
  Only when nobody listens it starts `server.ts` detached and waits for it.
- `server.ts` prints every received line (to the log file). Every incoming message restarts the `KEEP_ALIVE_SEC`
  countdown, so server (and socket) lives as long as messages keep coming, no matter from how many `send.sh` calls.
- only after `KEEP_ALIVE_SEC` of silence the server stops and removes the socket. First `send.sh` after that
  starts new server. And so on.

No message is dropped: client sends only through established connection, server on shutdown first removes socket
file (new clients spawn new server) and then reads all already accepted connections to the end.
Details in top comments of both files.

# how to use tools in this directory

```bash

# terminal 1: watch what the server receives (and its start/stop messages)
# -F: file doesn't have to exist yet
tail -F var/socket_on_demand.sock.log

# terminal 2: just send - no server is running, this call will start it
#             $(date ...) marks each execution in the log
echo "sent at $(date +%H:%M:%S)" | SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=10 /bin/bash bash/socket/socket_on_demand/send.sh
  # terminal 1: "[server PID] ... listening on ..." and then the line

# send again within 10 sec - the same server (the same PID) handles it, countdown starts again
echo "again" | SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=10 /bin/bash bash/socket/socket_on_demand/send.sh

# is server running?
ls -la var/socket_on_demand.sock
ps aux | grep socket_on_demand/server.ts | grep -v grep

# wait 10 sec
  # terminal 1: "[server PID] ... idle for 10 sec - stopping" and "stopped"
  # socket file is gone, process is gone

# send again - new server (new PID) is started
echo "after stop" | SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=10 /bin/bash bash/socket/socket_on_demand/send.sh

# slow stream - server stays alive as long as lines keep coming
seq 1 30 | perl -pe "system 'sleep 1'" | SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=10 /bin/bash bash/socket/socket_on_demand/send.sh

# many clients at once with no server running - still exactly one server survives, nothing is lost
for i in 1 2 3 4 5; do
  echo "client ${i}" | SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=10 /bin/bash bash/socket/socket_on_demand/send.sh &
done
wait

# drop test: 200 messages around server shutdowns (KEEP_ALIVE_SEC=1), then count - should print 200
for i in $(seq 1 200); do
  echo "drop_test ${i}" | SOCKET=var/socket_on_demand.sock KEEP_ALIVE_SEC=1 /bin/bash bash/socket/socket_on_demand/send.sh
  sleep 0.1
done
sleep 2
grep -c "^drop_test " var/socket_on_demand.sock.log

```

# env vars

| var              | where     | default         | meaning                                                |
| ---------------- | --------- | --------------- | ------------------------------------------------------ |
| `SOCKET`         | both      | required        | path to unix socket                                    |
| `KEEP_ALIVE_SEC` | both      | `60`            | server stops that long after the last incoming message |
| `LOG`            | `send.sh` | `${SOCKET}.log` | output of the server                                   |

NOTICE: `KEEP_ALIVE_SEC` is read by the server on start. Passing different value to `send.sh` while server
is already running changes nothing.

# where to put real logic

`handleLine()` in `server.ts`.
