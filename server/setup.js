import bcrypt from 'bcryptjs';import {q,pool} from './db.js';
const [email,pw]=process.argv.slice(2);
if(!email||!pw||pw.length<8)console.log('Usage: npm run admin -- email password(8+ chars)');
else if((await q('SELECT id FROM users LIMIT 1')).length)console.log('Users already exist.');
else{await q("INSERT INTO users(emp_no,name,email,role,password) VALUES('ADMIN','Administrator',?,'admin',?)",[email,await bcrypt.hash(pw,10)]);console.log('Admin created.');}
await pool.end();
