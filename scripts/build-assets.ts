import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist', 'web');

fs.mkdirSync(dist, { recursive: true });
fs.cpSync(path.join(root, 'src/web/views'), path.join(dist, 'views'), { recursive: true });
fs.cpSync(path.join(root, 'src/web/public'), path.join(dist, 'public'), { recursive: true });
fs.copyFileSync(path.join(root, 'src/web/mark.svg'), path.join(dist, 'mark.svg'));
console.log('assets copied to dist/web');
