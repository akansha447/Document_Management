# Parity Documents: React + Node.js + MySQL
Needs Node.js 20.6+ and MySQL 8 (or MariaDB).
1. Import server/schema.sql.
2. cd server, copy .env.example to .env and edit it, then: npm install
3. npm run admin -- admin@yourdomain.com "StrongPassword"
4. cd ../client, then: npm install && npm run build
5. cd ../server, then: npm start  and open http://localhost:4000
For production use HTTPS (set COOKIE_SECURE=true), and back up the database and server/storage together.
Moving from the PHP version: keep the database, skip steps 1 and 3, and copy storage/* into server/storage.
