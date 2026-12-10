const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const rooms = new Map();

const dice = [
  [0, 0, 4, 4, 4, 4],
  [5, 1, 1, 1, 5, 5],
  [2, 2, 2, 2, 6, 6],
  [3, 3, 3, 3, 3, 3]
];

const pairs = [
  [[1, 3], [0, 2]],
  [[1, 0], [3, 2]],
  [[1, 2], [0, 3]]
];

const token = () =>
  crypto.randomBytes(24).toString('hex');

function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split('?')[0];

  if (req.method === 'GET' && url === '/') {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8'
    });
    return res.end(
      fs.readFileSync(path.join(__dirname, 'index.html'))
    );
  }

  if (req.method !== 'POST' || !url.startsWith('/api/')) {
    return send(res, 404, { error: 'Nicht gefunden' });
  }

  try {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 10000) {
        return send(res, 413, { error: 'Anfrage zu groß' });
      }
    }

    const data = JSON.parse(body || '{}');
    const action = url.slice(5);

    if (action === 'create') {
      let code;

      for (const [key, room] of rooms) {
        if (Date.now() - room.updated > 86400000) {
          rooms.delete(key);
        }
      }

      if (rooms.size >= 1000) {
        return send(res, 503, {
          error: 'Zu viele Räume'
        });
      }

      do {
        code = crypto.randomBytes(3)
          .toString('hex').toUpperCase();
      } while (rooms.has(code));

      const room = {
        tokens: [token(), null],
        updated: Date.now(),
        state: {
          phase: 0,
          joined: [true, false],
          rounds: Array.from(
            { length: 3 }, () => [[], []]
          )
        }
      };

      rooms.set(code, room);

      return send(res, 200, {
        code,
        slot: 0,
        token: room.tokens[0],
        state: room.state
      });
    }

    const code = String(data.code || '')
      .trim().toUpperCase();

    const room = rooms.get(code);

    if (!room) {
      return send(res, 404, {
        error: 'Raum nicht gefunden'
      });
    }

    if (action === 'join') {
      if (room.state.joined[1]) {
        return send(res, 409, {
          error: 'Der Raum ist bereits voll'
        });
      }

      room.tokens[1] = token();
      room.state.joined[1] = true;
      room.updated = Date.now();

      return send(res, 200, {
        code,
        slot: 1,
        token: room.tokens[1],
        state: room.state
      });
    }

    const slot = data.slot;

    if (
      ![0, 1].includes(slot) ||
      !data.token ||
      room.tokens[slot] !== data.token
    ) {
      return send(res, 403, {
        error: 'Ungültige Anmeldung'
      });
    }

    const state = room.state;
    room.updated = Date.now();

    if (action === 'state') {
      return send(res, 200, { state });
    }

    if (action === 'roll') {
      const phase = state.phase;

      if (
        !state.joined[1] ||
        phase >= 3 ||
        data.phase !== phase
      ) {
        return send(res, 200, { state });
      }

      const rounds = state.rounds[phase][slot];

      if (
        rounds.length >= 11 ||
        data.round !== rounds.length
      ) {
        return send(res, 200, { state });
      }

      const pair = pairs[phase][slot];

      const result = pair.map(i =>
        dice[i][crypto.randomInt(6)]
      );

      rounds.push(result);

      if (
        state.rounds[phase][0].length === 11 &&
        state.rounds[phase][1].length === 11
      ) {
        state.phase++;
      }

      return send(res, 200, { state });
    }

    return send(res, 404, {
      error: 'Unbekannte Aktion'
    });

  } catch (error) {
    return send(res, 400, {
      error: 'Anfrage fehlgeschlagen'
    });
  }
});

const PORT = process.env.PORT || 3000;

server.listen(PORT, '0.0.0.0', () => {
  console.log('Efron-Server gestartet: ' + PORT);
});
