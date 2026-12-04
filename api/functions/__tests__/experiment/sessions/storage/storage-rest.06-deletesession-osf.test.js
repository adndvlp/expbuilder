import fetchMock from "../../../helpers/fetch-mock.js";
import { deleteSession } from "../../../../experiment/sessions/storage.js";

const api = "https://api.osf.io";
const componentFiles = `${api}/v2/nodes/comp42/files/`;
const folder = `${componentFiles}osfstorage/`;
const fileName = "EID_S1.csv";
const file = (id, name = fileName) => ({
  id,
  attributes: { name, kind: "file" },
  links: { delete: `https://files.osf.io/delete/${id}` },
});
const list = (data, next = null) => ({ status: 200, body: { data, links: { next } } });
const component = list([
  { attributes: { name: "osfstorage" }, relationships: { files: { links: { related: { href: folder } } } } },
]);
const deleted = { status: 204, body: "" };

beforeEach(() => {
  fetchMock.__reset();
});

describe("deleteSession — osf", () => {
  test.each([
    "comp42",
    "https://files.osf.io/v1/resources/comp42/providers/osfstorage/",
    `${folder}?meta=`,
  ])("uses the original component from %s", async reference => {
    const csv = file("original");
    fetchMock.__setMockResponses([component, list([csv]), deleted]);

    const result = await deleteSession("osf", "tok", reference, "EID", "S1");

    expect(result.success).toBe(true);
    expect(fetchMock.__getCalls().map(({ url, options }) => [url, options.method])).toEqual([
      [componentFiles, "GET"], [folder, "GET"], [csv.links.delete, "DELETE"],
    ]);
  });

  test("uses a receipt to find the original CSV on a later page", async () => {
    const csv = file("original", "renamed.csv");
    const nextPage = `${folder}?page=2`;
    fetchMock.__setMockResponses([component, list([file("replacement")], nextPage), list([csv]), deleted]);

    expect((await deleteSession("osf", "tok", "comp42", "EID", "S1", csv.id)).success).toBe(true);
    expect(fetchMock.__getCalls().map(({ url }) => url)).toEqual([componentFiles, folder, nextPage, csv.links.delete]);
  });

  test("retains a replacement file with the same name when its ID differs from the receipt", async () => {
    fetchMock.__setMockResponses([component, list([file("replacement")])]);

    const result = await deleteSession("osf", "tok", "comp42", "EID", "S1", "original");

    expect(result).toMatchObject({ success: false, errorCode: 409 });
    expect(fetchMock.__getCalls()).toHaveLength(2);
  });

  test("checks every page for a duplicate file name when there is no receipt", async () => {
    const nextPage = `${folder}?page=2`;
    fetchMock.__setMockResponses([component, list([file("first")], { href: nextPage }), list([file("second")])]);

    const result = await deleteSession("osf", "tok", "comp42", "EID", "S1");

    expect(result).toMatchObject({ success: false, errorCode: 409 });
    expect(fetchMock.__getCalls().map(({ url, options }) => [url, options.method])).toEqual([
      [componentFiles, "GET"], [folder, "GET"], [nextPage, "GET"],
    ]);
  });

  test("preserves the file when the listing cannot be completed", async () => {
    fetchMock.__setMockResponses([component, list([file("original")], folder)]);

    const result = await deleteSession("osf", "tok", "comp42", "EID", "S1");

    expect(result).toMatchObject({ success: false, errorCode: 502 });
    expect(fetchMock.__getCalls()).toHaveLength(2);
  });

  test("rejects a delete link outside the configured OSF service", async () => {
    const unsafeFile = { ...file("original"), links: { delete: "https://unrelated.example.test/file" } };
    fetchMock.__setMockResponses([component, list([unsafeFile])]);

    const result = await deleteSession("osf", "tok", "comp42", "EID", "S1");

    expect(result).toMatchObject({ success: false, errorCode: 502 });
    expect(fetchMock.__getCalls()).toHaveLength(2);
  });

  test("rejects an unrecognized folder reference before accessing OSF", async () => {
    const result = await deleteSession("osf", "tok", `${api}/v2/files/comp42/`, "EID", "S1");

    expect(result).toMatchObject({ success: false, errorCode: 409 });
    expect(fetchMock.__getCalls()).toHaveLength(0);
  });

  test("returns 404 when the target file is absent from the OSF listing", async () => {
    fetchMock.__setMockResponses([component, list([])]);

    const result = await deleteSession("osf", "tok", "comp42", "EID", "S1");

    expect(result).toMatchObject({ success: false, errorCode: 404 });
  });
});
