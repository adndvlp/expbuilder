import { bearerToken, parseForm, parseJson, parseMultipart, sendJson } from "../http-utils.mjs";
import { nextId, store, providerTimestamp } from "../store.mjs";
import { Buffer } from 'node:buffer';

function nodeJson(node, origin) {
  const base = origin + (node.kind === "users" ? "/v2/users/me" : `/v2/nodes/${node.id}`);
  return {
    id: node.id,
    type: node.kind,
    attributes: node.attributes,
    relationships: {
      files: { links: { related: { href: `${base}/files/` } } },
      children: { links: { related: { href: `${base}/children/` } } },
    },
  };
}

function listJson(items) {
  return {
    data: items.map((item) => item?.data ?? item),
    links: { first: null, last: null, next: null, prev: null, meta: { total: items.length, per_page: 10 } },
  };
}

function fileJson(nodeId, file, origin = '') {
  return {
    data: {
      id: file.id,
      type: "files",
      attributes: {
        name: file.name,
        kind: "file",
        path: `/${file.name}`,
        size: file.content?.length ?? 0,
        provider: "osfstorage",
        date_created: file.createdAt,
        date_modified: file.createdAt,
        current_version: file.version || 1,
      },
      links: {
        download: `${origin}/v2/files/${file.id}/`,
        upload: `${origin}/v2/files/${file.id}/`,
        info: `${origin}/v2/files/${file.id}/`,
        delete: `${origin}/v2/files/${file.id}/`,
      },
    },
  };
}

function ensureUser(token) {
  return store.osf.tokens.has(token);
}

export async function handleOsf(req, res, url, body, contentType) {
  const { pathname } = url;

  if (pathname === "/oauth2/token" && req.method === "POST") {
    const form = parseForm(body);
    const code = form.get("code");
    if (!code) {
      sendJson(res, 400, { error: "invalid_grant", error_description: "code is missing" });
      return;
    }
    const token = `osf-${code}-${nextId("tok")}`;
    store.osf.tokens.set(token, {});
    sendJson(res, 200, {
      access_token: token,
      token_type: "bearer",
      refresh_token: nextId("rt"),
      expires_in: 3600,
      scope: "osf.full_read osf.full_write",
    });
    return;
  }

  const token = bearerToken(req);
  if (!token || !ensureUser(token)) {
    sendJson(res, 401, { errors: [{ detail: "Authentication credentials were not provided." }] });
    return;
  }

  if (pathname === "/v2/users/me/" && req.method === "GET") {
    const userNode = { id: "me-user", kind: "users", attributes: { full_name: "Mock Researcher", given_name: "Mock", family_name: "Researcher", current_user_permissions: ["read", "write", "admin"] } };
    sendJson(res, 200, { data: nodeJson(userNode, url.origin) });
    return;
  }

  if (pathname === "/v2/users/me/nodes/" && req.method === "GET") {
    const filterTitle = url.searchParams.get("filter[title]") ?? "";
    const nodes = [...store.osf.nodes.values()].filter(
      (node) => !node.parentId && (!filterTitle || node.attributes.title.includes(filterTitle)),
    );
    sendJson(res, 200, listJson(nodes.map((n) => nodeJson(n, url.origin))));
    return;
  }

  if (pathname === "/v2/nodes/" && req.method === "POST") {
    const data = parseJson(body) ?? {};
    const attributes = data?.data?.attributes ?? {};
    const node = {
      id: nextId("node"),
      kind: "nodes",
      parentId: null,
      attributes: {
        title: attributes.title ?? "Untitled",
        description: attributes.description ?? "",
        category: attributes.category ?? "project",
        current_user_permissions: ["read", "write", "admin"],
      },
    };
    store.osf.nodes.set(node.id, node);
    sendJson(res, 201, { data: nodeJson(node, url.origin) });
    return;
  }

  const nodeMatch = pathname.match(/^\/v2\/nodes\/([^/]+)\/?$/);
  if (nodeMatch && req.method === "GET") {
    const node = store.osf.nodes.get(nodeMatch[1]);
    if (!node) {
      sendJson(res, 404, { errors: [{ detail: "Not found." }] });
      return;
    }
    sendJson(res, 200, { data: nodeJson(node, url.origin) });
    return;
  }

  const childrenMatch = pathname.match(/^\/v2\/nodes\/([^/]+)\/children\/?$/);
  if (childrenMatch && req.method === "POST") {
    const parentId = childrenMatch[1];
    const parent = store.osf.nodes.get(parentId);
    if (!parent) {
      sendJson(res, 404, { errors: [{ detail: "Not found." }] });
      return;
    }
    const data = parseJson(body) ?? {};
    const attributes = data?.data?.attributes ?? {};
    const child = {
      id: nextId("node"),
      kind: "nodes",
      parentId,
      attributes: {
        title: attributes.title ?? "Component",
        category: "project",
        current_user_permissions: ["read", "write", "admin"],
      },
    };
    store.osf.nodes.set(child.id, child);
    sendJson(res, 201, { data: nodeJson(child, url.origin) });
    return;
  }

  if (childrenMatch && req.method === "GET") {
    const parentId = childrenMatch[1];
    const children = [...store.osf.nodes.values()].filter((n) => n.parentId === parentId);
    sendJson(res, 200, listJson(children.map((n) => nodeJson(n, url.origin))));
    return;
  }

  const filesMatch = pathname.match(/^\/v2\/nodes\/([^/]+)\/files\/?$/);
  if (filesMatch && req.method === "GET") {
    const nodeId = filesMatch[1];
    const node = store.osf.nodes.get(nodeId);
    if (!node) {
      sendJson(res, 404, { errors: [{ detail: "Not found." }] });
      return;
    }
    const storageUrl = `${url.origin}/v2/nodes/${nodeId}/files/osfstorage/`;
    sendJson(res, 200, listJson([
      {
        id: "osfstorage-provider",
        type: "files",
        attributes: { name: "osfstorage", kind: "folder", provider: "osfstorage" },
        links: { upload: storageUrl },
        relationships: {
          files: { links: { related: { href: storageUrl } } },
        },
      },
    ]));
    return;
  }

  const storageMatch = pathname.match(/^\/v2\/nodes\/([^/]+)\/files\/osfstorage\/?$/);
  if (storageMatch && req.method === "POST") {
    const nodeId = storageMatch[1];
    const node = store.osf.nodes.get(nodeId);
    if (!node) {
      sendJson(res, 404, { errors: [{ detail: "Not found." }] });
      return;
    }
    const parts = parseMultipart(body, contentType ?? "");
    const filePart = parts.find((p) => p.name === "file" || p.filename);
    const name = url.searchParams.get("name") ?? filePart?.filename ?? "upload.csv";
    const file = {
      id: nextId("file"),
      nodeId,
      name,
      content: filePart ? Buffer.from(filePart.content) : Buffer.alloc(0),
      createdAt: providerTimestamp(),
    };
    store.osf.files.set(file.id, file);
    sendJson(res, 201, fileJson(nodeId, file, url.origin));
    return;
  }

  if (storageMatch && req.method === 'PUT') {
    const nodeId = storageMatch[1], name = url.searchParams.get('name');
    const existing = [...store.osf.files.values()].find(file => file.nodeId === nodeId && file.name === name);
    const file = { id: existing?.id || nextId('file'), nodeId, name, content: Buffer.from(body), createdAt: providerTimestamp(), version: (existing?.version || 0) + 1 };
    store.osf.files.set(file.id, file); sendJson(res, 201, fileJson(nodeId, file, url.origin)); return;
  }
  if (storageMatch && req.method === "GET") {
    const nodeId = storageMatch[1];
    const files = [...store.osf.files.values()].filter(file => !file.nodeId || file.nodeId === nodeId);
    sendJson(res, 200, listJson(files.map((f) => fileJson(nodeId, f, url.origin))));
    return;
  }

  const fileMatch = pathname.match(/^\/v2\/files\/([^/]+)\/?$/);
  if (fileMatch && req.method === 'PUT') {
    const file = store.osf.files.get(fileMatch[1]);
    if (!file) { sendJson(res, 404, {}); return; }
    file.content = Buffer.from(body); file.version = (file.version || 1) + 1;
    sendJson(res, 200, fileJson(file.nodeId, file, url.origin)); return;
  }
  if (fileMatch && req.method === "GET") {
    const file = store.osf.files.get(fileMatch[1]);
    if (!file) {
      sendJson(res, 404, { errors: [{ detail: "Not found." }] });
      return;
    }
    res.writeHead(200, { "Content-Type": "text/csv" });
    res.end(file.content);
    return;
  }

  if (fileMatch && req.method === "DELETE") {
    store.osf.files.delete(fileMatch[1]);
    res.writeHead(204);
    res.end();
    return;
  }

  sendJson(res, 404, { errors: [{ detail: "Not found." }] });
}
