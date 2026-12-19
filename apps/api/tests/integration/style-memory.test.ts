import request from 'supertest';
import { it, expect } from 'vitest';
import { startApp } from './app';
it('isolates private style references, detects competing edits and erases memory', async () => {
  const t = await startApp();
  try {
    const api = () => request(t.app.getHttpServer());
    const path = '/v1/me/style-memory';
    const a = await t.login('+989384223511');
    const b = await t.login('+989384223512');
    const write = (body: unknown) =>
      api()
        .put(path)
        .set('Authorization', 'Bearer ' + a.token)
        .send(body as object);
    const get = (token: string) =>
      api()
        .get(path)
        .set('Authorization', 'Bearer ' + token);
    await api().get(path).expect(401);
    const inspect = path + '/inspect';
    await api().post(inspect).send({}).expect(401);
    await api()
      .post(inspect)
      .set('Authorization', 'Bearer ' + a.token)
      .send({ consent: false, image: 'data:image/jpeg;base64,/9j/AAAA' })
      .expect(400);
    await api()
      .post(inspect)
      .set('Authorization', 'Bearer ' + a.token)
      .send({ consent: true, image: 'data:image/jpeg;base64,/9j/AAAA' })
      .expect('Cache-Control', /no-store/)
      .expect(200, { status: 'invalid' });
    const profile = {
      note: 'روزمره',
      likes: ['آبی'],
      avoids: [],
      tags: ['مینیمال'],
      learning: true,
      examples: [
        {
          image: 'data:image/jpeg;base64,/9j/AAAA',
          caption: 'مدل یقه',
          palette: ['آبی'],
          vision: { pieces: ['تی‌شرت'], details: ['یقه گرد'] },
        },
      ],
      votes: [],
    };
    await write({
      profile: {
        ...profile,
        examples: [{ image: 'https://example.org/a.jpg', palette: [], caption: '' }],
      },
      revision: null,
    }).expect(400);
    const created = await write({ profile, revision: null }).expect(200);
    const { revision } = created.body as { revision: string };
    expect(revision).toBeTruthy();
    expect((await get(b.token).expect(200)).body).toEqual({ profile: null, revision: null });
    expect((await get(a.token).expect('Cache-Control', /no-store/)).body).toEqual({
      profile,
      revision,
    });
    const updated = await write({ profile: { ...profile, learning: false }, revision }).expect(200);
    expect((await write({ profile: null, revision })).body).toMatchObject({ conflict: true });
    await write({
      profile: null,
      revision: (updated.body as { revision: string }).revision,
    }).expect(200);
    expect((await get(a.token)).body).toEqual({ profile: null, revision: null });
  } finally {
    await t.app.close();
  }
}, 150000);
