/*
 * HONK & DASH server: serves the static client + shared config and runs Socket.IO rooms.
 */
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { RoomManager } = require('./rooms');

const PORT = process.env.PORT || 3000;
const app = express();
app.use(express.static(path.join(__dirname, '..', 'client')));
app.use('/vendor/three', express.static(path.join(__dirname, '..', 'node_modules', 'three', 'build')));
app.use('/vendor/three-addons', express.static(path.join(__dirname, '..', 'node_modules', 'three', 'examples', 'jsm')));
app.use('/shared', express.static(path.join(__dirname, '..', 'shared')));
app.get('/health', (_req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 5000, pingTimeout: 6000, cors: { origin: false } });
const manager = new RoomManager(io);
io.on('connection', (socket) => manager.handle(socket));

server.listen(PORT, () => console.log(`🚗 Honk & Dash running at http://localhost:${PORT}`));
