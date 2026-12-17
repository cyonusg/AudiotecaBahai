import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { outboundClick } from '../src/lib/outbound.mjs';

const settings = {
  enabled: true, approved: true, consent: true,
  ids: new Map([['entrada', 'r000001'], ['otra', 'valor-no-permitido']]),
};

test('La medición permanece apagada sin configuración, aprobación o consentimiento', () => {
  assert.equal(outboundClick('entrada', 'spotify'), undefined);
  for (const flag of ['enabled', 'approved', 'consent']) {
    for (const value of [false, undefined, 'true']) {
      assert.equal(outboundClick('entrada', 'spotify', { ...settings, [flag]: value }), undefined);
    }
  }
});

test('El clic solo admite un código opaco y un destino previsto', () => {
  for (const destination of ['spotify', 'youtube', 'pdf', 'texto']) {
    assert.deepEqual(outboundClick('entrada', destination, settings), {
      event: 'outbound_click', resource_id: 'r000001', destination,
    });
  }
  assert.equal(outboundClick('otra', 'youtube', settings), undefined);
  assert.equal(outboundClick('desconocida', 'pdf', settings), undefined);
  assert.equal(outboundClick('entrada', 'https://example.org/', settings), undefined);
  assert.equal(outboundClick('entrada', 'spotify', { ...settings, ids: undefined }), undefined);
});

test('La plantilla de Tag Manager conecta el evento y bloquea el envío sin ID o permiso', () => {
  const { containerVersion: { tag, variable, trigger, container } } =
    JSON.parse(readFileSync('docs/plantillas/GTM-TH2SSFCR.json', 'utf8'));
  assert.equal(container.publicId, 'GTM-TH2SSFCR');
  const field = (list, key) => list.find(p => p.key === key);
  const id = variable.find(v => v.type === 'c');
  const reference = '{{' + id.name + '}}';
  assert.deepEqual(tag.map(t => t.type).sort(), ['gaawe', 'googtag']);
  for (const t of tag) {
    assert.equal(t.consentSettings.consentStatus, 'NEEDED');
    assert.equal(t.consentSettings.consentType.list[0].value, 'analytics_storage');
    const event = t.type === 'gaawe';
    assert.equal(t.tagFiringOption, event ? 'ONCE_PER_EVENT' : 'ONCE_PER_LOAD');
    assert.equal(field(t.parameter, event ? 'measurementIdOverride' : 'tagId').value, reference);
    const rule = trigger.find(r => r.triggerId === t.firingTriggerId[0]);
    assert.equal(rule.type, event ? 'CUSTOM_EVENT' : 'PAGEVIEW');
    assert.equal(rule.filter[0].type, 'MATCH_REGEX');
    assert.equal(field(rule.filter[0].parameter, 'arg0').value, reference);
    const pattern = new RegExp(field(rule.filter[0].parameter, 'arg1').value);
    assert.ok(!pattern.test(field(id.parameter, 'value').value));
    assert.ok(pattern.test('G-1234567890'));
    if (!event) continue;
    assert.equal(field(rule.customEventFilter[0].parameter, 'arg1').value, 'outbound_click');
    assert.equal(field(t.parameter, 'eventName').value, 'outbound_click');
    const params = field(t.parameter, 'eventSettingsTable').list;
    assert.deepEqual(params.map(p => field(p.map, 'parameter').value).sort(), ['destination', 'resource_id']);
    for (const { map } of params) {
      const v = variable.find(v => '{{' + v.name + '}}' === field(map, 'parameterValue').value);
      assert.equal(field(v.parameter, 'name').value, field(map, 'parameter').value);
    }
  }
});
