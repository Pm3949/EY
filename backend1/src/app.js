// src/app.js
import express from 'express';
import cors from 'cors';
import chatRoutes from './routes/chat.routes.js';

const app = express();
app.use(cors());
app.use(express.json());

app.use('/api', chatRoutes);

app.use((err, req, res, next) => {
  console.error('Unhandled:', err);
  res.status(500).json({ error: 'Internal server error' });
});

export default app;
