import { jest } from "@jest/globals";
import fetchMock from "../../helpers/fetch-mock.js";

const getGithubToken = jest.fn();
const getGithubOwner = jest.fn();
const getRepositoryInfo = jest.fn();
const deleteRepositoryGithub = jest.fn();
const repository = { id: 11, owner: "lab", name: "study" };

jest.unstable_mockModule("../../../oauth/providers/github/token.js", () => ({ getGithubToken, getGithubOwner }));
jest.unstable_mockModule("../../../experiment/hosting/services.js", () => ({ getRepositoryInfo, deleteRepositoryGithub }));
const { resolvePublishedRepository, removePublishedRepository } = await import("../../../experiment/hosting/published-repository.js");

beforeEach(() => {
  fetchMock.__reset();
  getGithubToken.mockReset().mockResolvedValue({ success: true, access_token: "token" });
  getGithubOwner.mockReset().mockResolvedValue("lab");
  getRepositoryInfo.mockReset().mockResolvedValue({ success: true, repo: repository });
  deleteRepositoryGithub.mockReset().mockResolvedValue({ success: true });
});

test("uses a verified GitHub ID and the current repository name after a rename", async () => {
  const renamed = { ...repository, name: "renamed-study" };
  getRepositoryInfo.mockResolvedValue({ success: true, repo: renamed });
  await removePublishedRepository("owner", repository);
  expect(deleteRepositoryGithub).toHaveBeenCalledWith("token", "lab", "renamed-study");
});

test("rejects a replacement repository and a different GitHub account", async () => {
  getRepositoryInfo.mockResolvedValueOnce({ success: true, repo: { ...repository, id: 99 } });
  await expect(removePublishedRepository("owner", repository)).rejects.toMatchObject({ status: 409 });
  getGithubOwner.mockResolvedValueOnce("different-account");
  await expect(removePublishedRepository("owner", repository)).rejects.toMatchObject({ status: 409 });
  expect(deleteRepositoryGithub).not.toHaveBeenCalled();
});

test.each(["EID", "other"])("uses the historical HTML only if it identifies the experiment as %s", async id => {
  fetchMock.__setMockResponses([{ status: 200, body: {
    type: "file", encoding: "base64",
    content: Buffer.from(`<script>\n  window.JSPSYCH_EXPERIMENT_ID = '${id}';\n</script>`).toString("base64"),
  } }]);
  const result = resolvePublishedRepository({ title: "Study" }, "EID", "owner");
  if (id === "EID") await expect(result).resolves.toEqual(repository);
  else await expect(result).rejects.toMatchObject({ status: 409 });
  expect(getRepositoryInfo).toHaveBeenCalledWith("token", "lab", "study");
});

test("a previously created pending repository can be removed before its HTML was uploaded", async () => {
  const experiment = { publication: { pendingRepository: repository, pendingRepositoryCreated: true } };
  await expect(resolvePublishedRepository(experiment, "EID", "owner")).resolves.toEqual(repository);
});

test("checks a 404 conservatively and distinguishes revoked permissions", async () => {
  getRepositoryInfo.mockResolvedValueOnce({ success: false, errorCode: 404 });
  await expect(removePublishedRepository("owner", repository)).rejects.toMatchObject({ status: 409 });
  expect(deleteRepositoryGithub).not.toHaveBeenCalled();
  deleteRepositoryGithub.mockResolvedValueOnce({ success: false, errorCode: 403 });
  await expect(removePublishedRepository("owner", repository)).rejects.toMatchObject({ status: 424 });
  deleteRepositoryGithub.mockResolvedValueOnce({ success: false });
  await expect(removePublishedRepository("owner", repository)).rejects.toMatchObject({ status: 503 });
});
