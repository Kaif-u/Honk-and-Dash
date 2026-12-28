/* Collects everything the browser needs into dist/. Wrangler runs this before each deploy. */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'dist');
const three = path.join(root, 'node_modules', 'three');
const copy = (from, to) => fs.cpSync(from, path.join(out, to), { recursive: true });
fs.rmSync(out, { recursive: true, force: true });
copy(path.join(root, 'client'), '.');
copy(path.join(root, 'shared'), 'shared');
copy(path.join(__dirname, 'socket.js'), 'socket.io/socket.io.js');
for (const f of ['three.module.js', 'three.core.js']) copy(path.join(three, 'build', f), 'vendor/three/' + f);
for (const f of ['geometries/RoundedBoxGeometry.js', 'utils/BufferGeometryUtils.js']) copy(path.join(three, 'examples', 'jsm', f), 'vendor/three-addons/' + f);
console.log('dist/ is ready');
