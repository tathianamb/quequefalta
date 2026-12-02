import { initializeApp } from "firebase-admin/app";

initializeApp();

export { telegramWebhook } from "./src/telegramWebhook.js";
export { pedirNaLista } from "./src/listaNutreai.js";
export { registrarComida } from "./src/receitaNutreai.js";
export { receberNota } from "./src/notaRightArm.js";
