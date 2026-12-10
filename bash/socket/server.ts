/**
 * NODE_OPTIONS= HOST=0.0.0.0 PORT=8080 SOCKET=var/socket.sock node --watch bash/socket/server.ts
 */

import http from "node:http";
import { createConnection } from "./libs/createConnection.ts";
import { checkIfSocket } from "./libs/checkIfSocket.ts";

const HOST = process.env.HOST ?? "127.0.0.1";
const PORT = Number(process.env.PORT ?? 8080);
const SOCKET = process.env.SOCKET as string;

checkIfSocket(SOCKET);

const clients = new Set<http.ServerResponse>();

const events: string[] = [];
const MAX_EVENTS = 200;

function addEvent(line: string) {
  line = line.trim();

  if (!line) {
    return;
  }

  events.unshift(line);

  if (events.length > MAX_EVENTS) {
    events.pop();
  }

  const payload = `data: ${JSON.stringify(line)}\n\n`;

  for (const client of clients) {
    client.write(payload);
  }
}

/**
 * Managed socket connection using createConnection.
 */
const conn = createConnection({
  socket: SOCKET,
  onLine: (line) => {
    addEvent(line);
  },
  onConnected: () => {
    console.log(`connected to ${SOCKET}`);
    addEvent(`[status] connected to ${SOCKET}`);
  },
  onClosed: () => {
    console.log(`socket connection closed to ${SOCKET}`);
    addEvent(`[status] socket connection closed to ${SOCKET}`);
  },
});

function sendEvent(line: string) {
  const success = conn.send(line);
  if (!success) {
    console.error("Cannot send event: socket is not connected");
    addEvent(`[status] error: cannot send event, socket is not connected`);
  }
}

const html = `
<!doctype html>
<html>
<head>
<meta charset="utf-8">

<title>Event Stream</title>

<!-- gcp-css: styles everything inside elements with class "gcp-css" (https://stopsopa.github.io/gcp-css/) -->
<link rel="stylesheet" href="https://stopsopa.github.io/gcp-css/gcp-css/gcp-css.css">

<style>
body {
    margin: 0;
    height: 100vh;
    display: flex;
    font-family: sans-serif;
}

.panel {
    width: 50%;
    padding: 20px;
    box-sizing: border-box;
}

.left {
    border-right: 1px solid #ccc;
}

textarea,
#log {
    font-family: monospace;
}

/* row: send | checkbox (send immediately) | example buttons */
#form .actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;

    /* #form to win with gcp-css margins (field gap below wrapper), which push elements out of the line */
    > * {
        margin: 0;
    }

    /* gcp-css shifts the box 2px down (top: 2px), in single line row it puts it below the center */
    .checkbox-wrapper input {
        top: 0;
    }
}

#log {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.event {
    padding: 4px;
    border-bottom: 1px solid #eee;
    white-space: pre-wrap;
    word-break: break-word;
}

.status-container {
    display: flex;
    align-items: center;
    gap: 8px;
}

.status-dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    display: inline-block;
}

.status-dot.disconnected {
    background-color: #ff4d4f;
    box-shadow: 0 0 6px #ff4d4f;
}

.status-dot.connected {
    background-color: #52c41a;
    box-shadow: 0 0 6px #52c41a;
}
</style>

</head>

<body>

<div class="panel left">

<form id="form" class="gcp-css">

<div class="input-wrapper">
    <textarea id="input" rows="2" data-testid="input" data-textareaautoresize="input"
    placeholder="event path/to/file.ts"></textarea>
    <label for="input">Event to emit</label>
</div>

<div class="actions">
    <button type="submit" data-testid="send">Send</button>

    <div class="checkbox-wrapper">
        <input type="checkbox" id="send-immediately" name="send-immediately" data-testid="send-immediately">
        <label for="send-immediately">send immediately</label>
    </div>

    <button type="button" class="secondary" data-example="file" data-testid="example-file">file</button>
    <button type="button" class="secondary" data-example="time" data-testid="example-time">time</button>
    <button type="button" class="secondary" data-example="multiline" data-testid="example-multiline">multiline</button>
</div>

</form>

</div>


<div class="panel">

<div class="status-container">
    <h3>Events</h3>
    <span id="status-dot" class="status-dot disconnected" title="Socket status"></span>
</div>

<div id="log"></div>

</div>


<!-- textarea-resize skill (cdn mode): auto height of textarea[data-textareaautoresize], imports ./addCss.js itself -->
<script type="module" src="https://stopsopa.github.io/cdn/textarea-resize/textareaResize.js"></script>

<script>

const input = document.getElementById("input");
const log = document.getElementById("log");
const statusDot = document.getElementById("status-dot");

function updateStatus(value) {
    if (value.includes("[status] connected to")) {
        statusDot.className = "status-dot connected";
    } else if (value.includes("[status]")) {
        statusDot.className = "status-dot disconnected";
    }
}

function addEvent(value) {
    const div = document.createElement("div");

    div.className = "event";
    div.textContent = value;

    log.prepend(div);
}


const source = new EventSource("/events");


source.onmessage = event => {
    const data = JSON.parse(event.data);
    updateStatus(data);
    addEvent(data);
};


// sends content of the textarea, textarea is never cleared
async function send() {
    const value = input.value.trim();

    if (!value) {
        return;
    }

    await fetch("/emit", {
        method: "POST",
        body: value
    });
}

function pad(n) {
    return String(n).padStart(2, "0");
}

// local time in format YYYY-MM-DD HH:MM:SS
function now() {
    const d = new Date();

    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate())
        + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
}

/**
 * Snippets for example buttons: key matches data-example attribute of the button.
 * To add new example add function here and button with data-example="key" in .actions
 */
const examples = {
    file: () => "event path/to/file.ts",
    time: () => "event " + now(),
    /**
     * Demonstrates the trick from libs/lineEncoding.ts (used by conn.send() and on receive in libs/createConnection.ts):
     * the transport is line based (one message = one line), so before sending
     *   1. every backslash is doubled
     *   2. every real new line is replaced with two characters: backslash + n
     * and the receiver reverses it. Thanks to step 1 a text which already contains backslash + n
     * is not confused with an encoded new line - message arrives in "Events" exactly as typed here:
     * still multiline and with literal backslash + n untouched.
     *
     * NOTICE: this html is a template literal in server.ts, so backslashes are doubled once more in the source.
     */
    multiline: () => [
        "event multiline: this message has real new lines",
        "literal \\\\n here is two characters (backslash + n), not a new line",
        "windows path C:\\\\new\\\\temp",
    ].join("\\n"),
};

const form = document.getElementById("form");

form.addEventListener("submit", e => {
    e.preventDefault();

    send();
});

/**
 * Example button: puts snippet into the textarea
 * and when checkbox "send immediately" is checked also sends it immediately
 */
form.addEventListener("click", e => {
    const button = e.target.closest("[data-example]");

    if (!button) {
        return;
    }

    input.value = examples[button.dataset.example]();

    if (document.getElementById("send-immediately").checked) {
        send();
    }
});

</script>

</body>
</html>
`;

const server = http.createServer(async (req, res) => {
  if (req.url === "/" && req.method === "GET") {
    res.writeHead(200, {
      "content-type": "text/html",
    });

    res.end(html);

    return;
  }

  if (req.url === "/events" && req.method === "GET") {
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });

    // send existing history in chronological order (oldest first so newest updates client status last)
    for (let i = events.length - 1; i >= 0; i--) {
      res.write(`data: ${JSON.stringify(events[i])}\n\n`);
    }

    clients.add(res);

    req.on("close", () => {
      clients.delete(res);
    });

    return;
  }

  if (req.url === "/emit" && req.method === "POST") {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk.toString();
    });

    req.on("end", () => {
      sendEvent(body);

      res.writeHead(204);

      res.end();
    });

    return;
  }

  res.writeHead(404);
  res.end();
});

server.listen(PORT, HOST, () => {
  console.log(`http://${HOST}:${PORT}`);
});
