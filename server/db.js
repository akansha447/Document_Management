import mysql from 'mysql2/promise';
const e=process.env;
export const pool=mysql.createPool({host:e.DB_HOST,user:e.DB_USER,password:e.DB_PASS,database:e.DB_NAME,dateStrings:true});
export const q=async(s,p=[])=>(await pool.query(s,p))[0];
