import {after, before, describe, it} from 'node:test';
import assert from 'node:assert/strict';
import {startServer} from './server-helper.js';

const VIETNAMESE_REGEX =
  /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i;

function assertVietnameseError(res) {
  assert.equal(res.status, 400);
  assert.equal(typeof res.body?.error, 'string');
  assert.ok(res.body.error.trim().length > 0, 'Error message should not be empty');
  assert.match(res.body.error, VIETNAMESE_REGEX, 'Error message should be in Vietnamese');
  assert.doesNotMatch(res.body.error, /SyntaxError|TypeError|at\s+\w+/i, 'Should not leak internal error details');
}

describe('Invalid JSON and payload handling', () => {
  let server;

  before(async () => {
    server = await startServer();
  });

  after(async () => {
    await server.stop();
  });

  const assertServerHealthy = async () => {
    const health = await server.api('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
  };

  it('returns 400 in Vietnamese and stays alive on malformed JSON for POST /api/bookings', async () => {
    const res = await server.api('/api/bookings', {
      method: 'POST',
      body: '{bad',
    });
    assertVietnameseError(res);
    await assertServerHealthy();

    const validRes = await server.api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({
        roomId: 1,
        owner: 'Nam',
        title: 'Họp sau lỗi JSON',
        date: '2030-06-01',
        startTime: '09:00',
        endTime: '10:00',
      }),
    });
    assert.equal(validRes.status, 201);
  });

  it('returns 400 in Vietnamese and stays alive on empty body for POST /api/bookings', async () => {
    const res = await server.api('/api/bookings', {
      method: 'POST',
      body: '',
    });
    assertVietnameseError(res);
    await assertServerHealthy();
  });

  it('returns 400 in Vietnamese and stays alive on null and non-object JSON for POST /api/bookings', async () => {
    for (const payload of ['null', '[]', '"hello"', '123', 'true']) {
      const res = await server.api('/api/bookings', {
        method: 'POST',
        body: payload,
      });
      assertVietnameseError(res);
    }
    await assertServerHealthy();
  });

  it('returns 400 in Vietnamese on missing required fields for POST /api/bookings', async () => {
    const missingCases = [
      {},
      {roomId: 1, owner: 'Nam'},
      {roomId: 1, owner: 'Nam', title: 'Thiếu ngày giờ'},
    ];
    for (const payload of missingCases) {
      const res = await server.api('/api/bookings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      assertVietnameseError(res);
    }
    await assertServerHealthy();
  });

  it('returns 400 in Vietnamese on wrong data types for POST /api/bookings', async () => {
    const wrongTypeCases = [
      {roomId: true, owner: 'Nam', title: 'roomId boolean', date: '2030-06-02', startTime: '09:00', endTime: '10:00'},
      {roomId: [1], owner: 'Nam', title: 'roomId array', date: '2030-06-02', startTime: '09:00', endTime: '10:00'},
      {roomId: 1, owner: 123, title: ['hop'], date: 20300602, startTime: 900, endTime: 1000},
      {
        roomId: 1,
        owner: 'Nam',
        title: 'repeatWeekly sai kiểu',
        date: '2030-06-02',
        startTime: '09:00',
        endTime: '10:00',
        repeatWeekly: 'yes',
      },
      {
        roomId: 1,
        owner: 'Nam',
        title: 'skipConflicts sai kiểu',
        date: '2030-06-02',
        startTime: '09:00',
        endTime: '10:00',
        repeatWeekly: true,
        weeks: 2,
        skipConflicts: 'yes',
      },
    ];
    for (const payload of wrongTypeCases) {
      const res = await server.api('/api/bookings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      assertVietnameseError(res);
    }
    await assertServerHealthy();
  });

  it('returns 400 in Vietnamese and stays alive on malformed JSON, null, and invalid scope for PATCH /api/bookings/:id/cancel', async () => {
    const createRes = await server.api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({
        roomId: 2,
        owner: 'Nam',
        title: 'Lịch kiểm tra hủy lỗi',
        date: '2030-06-05',
        startTime: '10:00',
        endTime: '11:00',
      }),
    });
    assert.equal(createRes.status, 201);

    const bookings = (await server.api('/api/bookings?owner=Nam')).body;
    const target = bookings.find((b) => b.title === 'Lịch kiểm tra hủy lỗi' && b.date === '2030-06-05');
    assert.ok(target);

    for (const badBody of ['{bad', 'null', '[]', JSON.stringify({scope: 123}), JSON.stringify({scope: 'all'})]) {
      const res = await server.api(`/api/bookings/${target.id}/cancel`, {
        method: 'PATCH',
        body: badBody,
      });
      assertVietnameseError(res);
    }

    await assertServerHealthy();

    // Subsequent valid cancel request still succeeds
    const validCancel = await server.api(`/api/bookings/${target.id}/cancel`, {
      method: 'PATCH',
      body: JSON.stringify({scope: 'single'}),
    });
    assert.equal(validCancel.status, 200);
    assert.equal(validCancel.body.status, 'cancelled');
  });

  it('returns 400 in Vietnamese and stays alive on malformed JSON, empty body, and null for PATCH /api/bookings/:id/reschedule', async () => {
    const createRes = await server.api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({
        roomId: 3,
        owner: 'Nam',
        title: 'Lịch kiểm tra đổi giờ lỗi',
        date: '2030-06-06',
        startTime: '10:00',
        endTime: '11:00',
      }),
    });
    assert.equal(createRes.status, 201);

    const bookings = (await server.api('/api/bookings?owner=Nam')).body;
    const target = bookings.find((b) => b.title === 'Lịch kiểm tra đổi giờ lỗi' && b.date === '2030-06-06');
    assert.ok(target);

    for (const badBody of ['{bad', '', 'null', '[]', JSON.stringify({startTime: 900, endTime: 1000})]) {
      const res = await server.api(`/api/bookings/${target.id}/reschedule`, {
        method: 'PATCH',
        body: badBody,
      });
      assertVietnameseError(res);
    }

    await assertServerHealthy();

    // Subsequent valid reschedule request still succeeds
    const validReschedule = await server.api(`/api/bookings/${target.id}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify({startTime: '11:00', endTime: '12:00'}),
    });
    assert.equal(validReschedule.status, 200);
    assert.equal(validReschedule.body.startTime, '11:00');
  });
});
