// src/routes/chat.routes.js
import { Router } from 'express';
import { chatHandler, resetHandler } from '../controllers/chat.controller.js';

const router = Router();

router.post('/chat', chatHandler);
router.post('/reset', resetHandler);

export default router;
