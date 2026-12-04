import { db } from "../../../../app.js";
import { osfDisconnectFields } from "../index.js";

/**
 * Desconectar OSF
 */
export async function handleDisconnect(req, res) {
  const uid = req.body?.uid ?? req.query?.uid;

  if (!uid) {
    return res.status(400).json({
      success: false,
      message: "Missing required parameter: uid",
    });
  }

  // Eliminar tokens de Firestore (osfTokens = OAuth, osfToken = manual)
  await db.collection("users").doc(uid).set(
    osfDisconnectFields,
    { merge: true },
  );

  console.log("OSF token disconnected for user:", uid);

  return res.status(200).json({
    success: true,
    message: "OSF disconnected successfully",
  });
}
