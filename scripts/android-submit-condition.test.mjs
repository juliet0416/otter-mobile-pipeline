import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';
import { runInNewContext } from 'node:vm';

import { buildFeishuCardPayload } from './notify-feishu-release.mjs';

const workflow = readFileSync(new URL('../.github/workflows/mobile-android-release.yml', import.meta.url), 'utf8');
const submitJob = workflow.match(/^  submit:\n([\s\S]*?)(?=^  \w+:|$(?![\s\S]))/m)?.[1];
assert.ok(submitJob, 'Android workflow must have a submit job');
const condition = submitJob.match(/^    if: (.+)$/m)?.[1]
  ?.replace(/^\$\{\{\s*|\s*\}\}$/g, '');
assert.ok(condition, 'Android submit job must have a condition');

function canSubmit({ prepare = 'success', build = 'success', hasSubmit = 'true', cancelled = false } = {}) {
  // 执行 workflow 中实际的条件；覆盖取消信号和依赖任务结果的不同组合。
  return runInNewContext(condition, {
    always: () => true,
    cancelled: () => cancelled,
    needs: {
      prepare: { result: prepare, outputs: { has_submit: hasSubmit } },
      build: { result: build },
    },
  });
}

describe('Android Google Play submit condition', () => {
  test('allows store submission after successful preparation and build', () => {
    assert.equal(canSubmit(), true);
  });

  for (const build of ['cancelled', 'failure', 'skipped']) {
    test(`does not download or submit an artifact after a ${build} build`, () => {
      assert.equal(canSubmit({ build }), false);
    });
  }

  test('does not submit when the workflow is cancelled after building', () => {
    assert.equal(canSubmit({ cancelled: true }), false);
  });

  test('does not submit APK or unrequested store releases', () => {
    assert.equal(canSubmit({ hasSubmit: 'false' }), false);
  });

  test('does not submit after failed preparation', () => {
    assert.equal(canSubmit({ prepare: 'failure' }), false);
  });

  test('reports a cancelled AAB build with skipped submission as cancelled', () => {
    const build = 'cancelled';
    assert.equal(canSubmit({ build, cancelled: true }), false);
    const payload = buildFeishuCardPayload({
      platform: 'android',
      jobResults: ['success', build, 'skipped'],
    });
    assert.equal(payload.card.header.title.content, 'Android 打包已取消');
    assert.equal(payload.card.header.template, 'grey');
  });

  test('keeps real Google Play upload failures visible', () => {
    const payload = buildFeishuCardPayload({
      platform: 'android',
      jobResults: ['success', 'success', 'failure'],
    });
    assert.equal(payload.card.header.title.content, 'Android 打包失败');
    assert.equal(payload.card.header.template, 'red');
  });
});
