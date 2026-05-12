import express from 'express';
import cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import http from 'http';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
app.use(cors());

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  // Parse parameters from URL
  const url = new URL(req.url, `http://${req.headers.host}`);
  const language = url.searchParams.get('language') || 'en-US';
  const keywordsParam = url.searchParams.get('keywords');
  
  let keywords = [];
  if (keywordsParam) {
    try {
      keywords = JSON.parse(decodeURIComponent(keywordsParam));
    } catch (e) {
      console.error('Failed to parse keywords', e);
    }
  }

  // Set up connection to Deepgram using raw WebSocket
  const urlParams = new URLSearchParams({
    model: 'nova-3',
    language: language,
    encoding: 'linear16',
    sample_rate: '16000',
    channels: '1',
    smart_format: 'true',
    interim_results: 'true',
    utterance_end_ms: '1000',
    vad_events: 'true',
  });
  
  if (keywords && keywords.length > 0) {
    keywords.forEach(k => urlParams.append('keyterm', `${k}:2`));
  }

  const deepgramUrl = `wss://api.deepgram.com/v1/listen?${urlParams.toString()}`;

  const dgWs = new WebSocket(deepgramUrl, {
    headers: {
      Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`
    }
  });

  dgWs.on('open', () => {
    ws.send(JSON.stringify({ type: 'SystemMessage', message: 'Connected to Deepgram' }));
  });

  dgWs.on('message', (data) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data.toString());
    }
  });

  dgWs.on('unexpected-response', (req, res) => {
    let body = '';
    res.on('data', chunk => { body += chunk.toString(); });
    res.on('end', () => {
      console.error('Deepgram unexpected response:', res.statusCode, body);
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'SystemError', error: `Deepgram API error ${res.statusCode}: ${body}` }));
        ws.close();
      }
    });
  });

  dgWs.on('error', (err) => {
    console.error('Deepgram connection error:', err);
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'SystemError', error: err.message }));
    }
  });

  dgWs.on('close', () => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.close();
    }
  });

  ws.on('message', (message) => {
    if (dgWs.readyState === WebSocket.OPEN) {
      dgWs.send(message);
    }
  });

  ws.on('close', () => {
    if (dgWs.readyState === WebSocket.OPEN) {
      dgWs.close();
    }
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Backend server listening on port ${PORT}`);
});
