/*
 * (c) Copyright Ascensio System SIA 2026
 *
 * MIT Licensed
 */

/*
 * Smoke tests for the main user scenarios (see HANDOVER.md, section 2).
 * Strapi, the upload plugin and the Document Server are mocked; controllers and
 * services are the real ones. Tests marked `test.failing` document known bugs
 * (HANDOVER.md, section 6) - when a bug is fixed, Jest will report the test as
 * "unexpectedly passing": switch it to a regular `test`.
 */
import jwt from 'jsonwebtoken';
import axios from 'axios';

import controllers from '../controllers';
import fileServiceFactory from '../services/file';
import jwtServiceFactory from '../services/jwt';
import settingsServiceFactory from '../services/settings';

jest.mock('axios');

const DS_URL = 'https://ds.example.com';
const DS_SECRET = 'ds-secret-123';
const USER_TOKEN_SECRET = 'users-permissions-secret';

const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';

const makeUploadFile = (overrides = {}) => ({
  id: 42,
  name: 'Quarterly Report.docx',
  ext: '.docx',
  mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  hash: 'Quarterly_Report_1a2b3c4d5e',
  url: '/uploads/Quarterly_Report_1a2b3c4d5e.docx',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const createStrapi = ({ files = [makeUploadFile()], store = { dsURL: DS_URL, dsSecret: DS_SECRET } } = {}) => {
  const db = new Map(files.map((f) => [String(f.id), { ...f }]));
  let storeValue = store;

  const upload = {
    findOne: jest.fn(async (id) => db.get(String(id)) || null),
    replace: jest.fn(async (id, { data }) => {
      const current = db.get(String(id));
      const next = { ...current, size: data.fileInfo.size, updatedAt: new Date(Date.now() + 1000).toISOString() };
      db.set(String(id), next);
      return next;
    }),
    upload: jest.fn(async ({ data }) => [{ id: 100, name: data.fileInfo.name }]),
  };

  const strapi = {
    store: () => ({
      get: async () => storeValue,
      set: async ({ value }) => { storeValue = value; },
    }),
    service: (uid) => {
      if (uid === 'plugin::upload.upload') return upload;
      throw new Error(`unexpected service ${uid}`);
    },
    plugin: (name) => {
      if (name === 'upload') return { service: () => upload };
      if (name === 'users-permissions') {
        return {
          services: {
            jwt: {
              issue: async (payload, opts) => jwt.sign(payload, USER_TOKEN_SECRET, opts),
              verify: async (token) => jwt.verify(token, USER_TOKEN_SECRET),
            },
          },
        };
      }
      if (name === 'onlyoffice') return { service: (s) => services[s] };
      throw new Error(`unexpected plugin ${name}`);
    },
    _upload: upload,
    _getStore: () => storeValue,
  };

  const services = {
    file: fileServiceFactory({ strapi }),
    jwt: jwtServiceFactory({ strapi }),
    settings: settingsServiceFactory({ strapi }),
  };

  return strapi;
};

const ability = (allowed) => ({ can: (action) => allowed.includes(action) });
const EDITOR_RIGHTS = ['plugin::upload.read', 'plugin::upload.assets.update'];
const VIEWER_RIGHTS = ['plugin::upload.read'];

const makeCtx = ({ params = {}, body, query, headers = {}, state = {} } = {}) => {
  const ctx = {
    params,
    secure: true,
    header: { 'user-agent': DESKTOP_UA, ...headers },
    request: { body, query, header: { host: 'cms.example.com', ...headers } },
    state,
    send: jest.fn((v) => { ctx.body = v; return v; }),
    forbidden: jest.fn(() => { ctx.status = 403; }),
    unauthorized: jest.fn(() => { ctx.status = 401; }),
    badRequest: jest.fn(() => { ctx.status = 400; }),
    response: { redirect: jest.fn() },
  };
  return ctx;
};

const getEditorConfig = async ({ rights = EDITOR_RIGHTS, fileId = '42', ua = DESKTOP_UA, user } = {}) => {
  const ctx = makeCtx({
    params: { file: fileId, locale: 'de' },
    headers: { 'user-agent': ua },
    state: { user: user || { id: 1, firstname: 'Ann', lastname: 'Lee' }, userAbility: ability(rights) },
  });
  await controllers.editor.getEditor(ctx);
  return ctx;
};

const dsCallback = (payload) => {
  const token = jwt.sign(payload, DS_SECRET);
  const ctx = makeCtx({ body: { ...payload, token } });
  return controllers.callback.handle(ctx).then(() => ctx);
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  axios.mockReset?.();
  axios.post?.mockReset?.();
  global.strapi = createStrapi();
});

afterEach(() => {
  console.error.mockRestore();
});

describe('Smoke: settings (feature 1)', () => {
  const service = () => global.strapi.plugin('onlyoffice').service('settings');

  test('valid DS (version 8.x) + secret is saved', async () => {
    axios.post.mockResolvedValue({ data: { error: 0, version: '8.3.0.1' } });
    await service().updateSettings({ dsURL: 'https://new-ds.example.com', dsSecret: 'new-secret' });

    expect(global.strapi._getStore()).toEqual({ dsURL: 'https://new-ds.example.com', dsSecret: 'new-secret' });
    const [url, body] = axios.post.mock.calls[0];
    expect(url).toBe('https://new-ds.example.com/coauthoring/CommandService.ashx');
    expect(jwt.verify(JSON.parse(body).token, 'new-secret').c).toBe('version');
  });

  test('unreachable DS is rejected and settings stay unchanged', async () => {
    axios.post.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(service().updateSettings({ dsURL: 'https://down.example.com', dsSecret: 'secret' })).rejects.toThrow();
    expect(global.strapi._getStore().dsURL).toBe(DS_URL);
  });

  test('DS 7.0 is rejected (check is parseFloat(version) > 7)', async () => {
    axios.post.mockResolvedValue({ data: { error: 0, version: '7.0.1' } });
    await expect(service().updateSettings({ dsURL: DS_URL, dsSecret: 'secret' })).rejects.toThrow();
  });

  test('DS 7.1 is accepted', async () => {
    axios.post.mockResolvedValue({ data: { error: 0, version: '7.1.0' } });
    await expect(service().updateSettings({ dsURL: DS_URL, dsSecret: 'secret' })).resolves.toBeUndefined();
  });

  test('empty secret is rejected', async () => {
    await expect(service().updateSettings({ dsURL: DS_URL, dsSecret: '' })).rejects.toThrow();
  });
});

describe('Smoke: open editor (features 3, 4, 6)', () => {
  test('editor role gets a signed edit config for docx', async () => {
    const ctx = await getEditorConfig();
    const cfg = ctx.body;

    expect(ctx.forbidden).not.toHaveBeenCalled();
    expect(cfg.server).toBe(DS_URL);
    expect(cfg.documentType).toBe('word');
    expect(cfg.editorConfig.mode).toBe('edit');
    expect(cfg.document.permissions.edit).toBe(true);
    expect(cfg.editorConfig.lang).toBe('de');
    expect(cfg.editorConfig.user).toEqual({ id: 1, name: 'Ann Lee' });
    expect(cfg.editorConfig.callbackUrl).toBe('https://cms.example.com/onlyoffice/callback');
    expect(cfg.document.url).toMatch(/^https:\/\/cms\.example\.com\/onlyoffice\/file\?token=/);
    expect(cfg.type).toBe('desktop');

    const signed = jwt.verify(cfg.token, DS_SECRET);
    expect(signed.document.key).toBe(cfg.document.key);
  });

  test('read-only role gets view mode', async () => {
    const cfg = (await getEditorConfig({ rights: VIEWER_RIGHTS })).body;
    expect(cfg.editorConfig.mode).toBe('view');
    expect(cfg.document.permissions.edit).toBe(false);
    expect(cfg.document.permissions.download).toBe(true);
  });

  test('pdf opens in view mode even for editors', async () => {
    global.strapi = createStrapi({ files: [makeUploadFile({ name: 'a.pdf', ext: '.pdf', hash: 'a_0000000000' })] });
    const cfg = (await getEditorConfig()).body;
    expect(cfg.documentType).toBe('word');
    expect(cfg.editorConfig.mode).toBe('view');
  });

  test('xlsx and pptx map to cell / slide editors', async () => {
    global.strapi = createStrapi({
      files: [
        makeUploadFile({ id: 1, name: 'b.xlsx', ext: '.xlsx', hash: 'b_1111111111' }),
        makeUploadFile({ id: 2, name: 'c.pptx', ext: '.pptx', hash: 'c_2222222222' }),
      ],
    });
    expect((await getEditorConfig({ fileId: '1' })).body.documentType).toBe('cell');
    expect((await getEditorConfig({ fileId: '2' })).body.documentType).toBe('slide');
  });

  test('user without Media Library access is forbidden', async () => {
    const ctx = await getEditorConfig({ rights: [] });
    expect(ctx.forbidden).toHaveBeenCalled();
    expect(ctx.send).not.toHaveBeenCalled();
  });

  test('unsupported format is forbidden', async () => {
    global.strapi = createStrapi({ files: [makeUploadFile({ name: 'x.zip', ext: '.zip', hash: 'x_3333333333' })] });
    expect((await getEditorConfig()).forbidden).toHaveBeenCalled();
  });

  test('mobile user agent gets mobile editor', async () => {
    expect((await getEditorConfig({ ua: MOBILE_UA })).body.type).toBe('mobile');
  });

  test('user without lastname is accepted', async () => {
    const cfg = (await getEditorConfig({ user: { id: 7, firstname: 'Solo' } })).body;
    expect(cfg.editorConfig.user.name).toBe('Solo');
  });
});

describe('Smoke: Document Server downloads the file', () => {
  test('download URL from editor config redirects to the file', async () => {
    const cfg = (await getEditorConfig()).body;
    const token = new URL(cfg.document.url).searchParams.get('token');
    const ctx = makeCtx({ query: { token } });

    await controllers.file.download(ctx);
    expect(ctx.response.redirect).toHaveBeenCalledWith('/uploads/Quarterly_Report_1a2b3c4d5e.docx');
  });

  test('missing token - 401, forged token - 403', async () => {
    const noToken = makeCtx({ query: {} });
    await controllers.file.download(noToken);
    expect(noToken.unauthorized).toHaveBeenCalled();

    const forged = makeCtx({ query: { token: jwt.sign({ id: 42 }, 'wrong') } });
    await controllers.file.download(forged);
    expect(forged.forbidden).toHaveBeenCalled();
  });
});

describe('Smoke: save callback (feature 4)', () => {
  test('callback signed with a wrong secret is rejected', async () => {
    const token = jwt.sign({ key: 'k', status: 2, url: 'https://ds/x' }, 'wrong-secret');
    const ctx = makeCtx({ body: { token } });
    await controllers.callback.handle(ctx);
    expect(ctx.body).toEqual({ error: 1 });
    expect(global.strapi._upload.replace).not.toHaveBeenCalled();
  });

  test('status 1 (editing) and 4 (closed w/o changes) are acknowledged without saving', async () => {
    for (const status of [1, 4]) {
      const ctx = await dsCallback({ key: 'any', status });
      expect(ctx.body).toEqual({ error: 0 });
    }
    expect(global.strapi._upload.replace).not.toHaveBeenCalled();
  });

  test('status 3 / 7 (save error) answers error 1', async () => {
    expect((await dsCallback({ key: 'any', status: 3 })).body).toEqual({ error: 1 });
    expect((await dsCallback({ key: 'any', status: 7 })).body).toEqual({ error: 1 });
  });

  test.failing('status 2 replaces the edited file in Media Library', async () => {
    const cfg = (await getEditorConfig()).body;
    axios.mockResolvedValue({ data: Buffer.from('new content'), headers: { 'content-length': '11' } });

    const ctx = await dsCallback({ key: cfg.document.key, status: 2, url: 'https://ds.example.com/cache/out.docx' });

    expect(ctx.body).toEqual({ error: 0 });
    expect(global.strapi._upload.replace).toHaveBeenCalledWith(42, expect.anything());
  });

  test.failing('document key changes after the file was saved', async () => {
    const before = (await getEditorConfig()).body.document.key;
    await global.strapi._upload.replace(42, { data: { fileInfo: { size: 1 } } });
    const after = (await getEditorConfig()).body.document.key;
    expect(after).not.toBe(before);
  });
});

describe('Smoke: Save As (feature 5)', () => {
  test('downloads the result from DS and uploads it as a new file', async () => {
    axios.mockResolvedValue({ data: Buffer.from('copy'), headers: { 'content-length': '4' } });
    const ctx = makeCtx({
      body: { title: 'Copy of report.docx', url: 'https://ds.example.com/cache/copy.docx' },
      state: { user: { id: 1 } },
    });

    await controllers.file.saveAs(ctx);

    expect(ctx.badRequest).not.toHaveBeenCalled();
    expect(axios).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://ds.example.com/cache/copy.docx' }));
    expect(global.strapi._upload.upload).toHaveBeenCalledTimes(1);
    expect(global.strapi._upload.upload.mock.calls[0][0].data.fileInfo.name).toBe('Copy of report.docx');
  });

  test('DS download failure - 400', async () => {
    axios.mockRejectedValue(new Error('404'));
    const ctx = makeCtx({ body: { title: 't', url: 'https://ds.example.com/missing' }, state: { user: { id: 1 } } });
    await controllers.file.saveAs(ctx);
    expect(ctx.badRequest).toHaveBeenCalled();
  });

  test.failing('user without create permission is rejected', async () => {
    axios.mockResolvedValue({ data: Buffer.from('copy'), headers: { 'content-length': '4' } });
    const ctx = makeCtx({
      body: { title: 'x.docx', url: 'https://ds.example.com/cache/x.docx' },
      state: { user: { id: 1 }, userAbility: ability(VIEWER_RIGHTS) },
    });
    await controllers.file.saveAs(ctx);
    expect(global.strapi._upload.upload).not.toHaveBeenCalled();
  });

  test.failing('URL outside the Document Server is rejected', async () => {
    axios.mockResolvedValue({ data: Buffer.from('secret'), headers: { 'content-length': '6' } });
    const ctx = makeCtx({
      body: { title: 'x.docx', url: 'http://169.254.169.254/latest/meta-data' },
      state: { user: { id: 1 }, userAbility: ability(['plugin::upload.read', 'plugin::upload.assets.create']) },
    });
    await controllers.file.saveAs(ctx);
    expect(axios).not.toHaveBeenCalled();
  });
});
