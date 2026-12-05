import type { User } from "firebase/auth";
import { getOsfManageUrl } from "./osfUrls";

type TokenAction =
  | { action: "saveToken"; token: string; projectId: string }
  | { action: "disconnect" };

export async function updateOsfToken(user: User, projectId: string, request: TokenAction) {
  const { action, ...fields } = request;
  const response = await fetch(getOsfManageUrl(import.meta.env.DEV, projectId), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${await user.getIdToken()}`,
    },
    body: JSON.stringify({ action, uid: user.uid, ...fields }),
  });
  return response.json();
}
