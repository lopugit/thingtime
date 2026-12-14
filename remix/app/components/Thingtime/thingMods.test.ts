import assert from 'node:assert/strict';
import test from 'node:test';
import { PASSWORD_ENTRY_KIND } from '~/passwords/model';
import { getThingtimeSchema } from '~/schemas/registry';
import { THING_FIELD_TYPES, shiftThingField, thingFieldSections, thingFieldsShape } from './thingMods';

test('the fields layout reads its heading, field list and details from the password entry schema', () => {
  const shape = thingFieldsShape(getThingtimeSchema(PASSWORD_ENTRY_KIND)!);
  assert.equal(shape.title, 'title');
  assert.equal(shape.list?.name, 'fields');
  // The add-field menu leads with the everyday types, in a fixed order.
  assert.deepEqual(shape.list?.types.slice(0, 8), ['text', 'url', 'email', 'address', 'date', 'totp', 'password', 'phone']);
  assert.ok(shape.list?.types.every(type => THING_FIELD_TYPES[type]));
  assert.deepEqual(shape.scalars.map(field => field.name), ['passwordType', 'tags', 'favorite', 'archived']);
});

test('a schema without a labelled field list draws no field rows', () => {
  assert.deepEqual(thingFieldsShape({ fields: [{ name: 'note', type: 'string', required: false, description: '' }] }), { scalars: [] });
  assert.deepEqual(thingFieldsShape(undefined), { scalars: [] });
});

test('consecutive fields with one section form one group', () => {
  const groups = thingFieldSections([{ id: 'a' }, { id: 'b' }, { id: 'c', section: 'Security' }, { id: 'd' }]);
  assert.deepEqual(groups.map(group => [group.section, group.start, group.fields.map(field => field.id)]), [['', 0, ['a', 'b']], ['Security', 2, ['c']], ['', 3, ['d']]]);
});

test('moving a field past the edge of its section joins the neighbouring section', () => {
  const fields = [{ id: 'a' }, { id: 'b' }, { id: 'c', section: 'Security' }];
  assert.deepEqual(shiftThingField(fields, 0, 1).map(field => field.id), ['b', 'a', 'c']);
  assert.deepEqual(shiftThingField(fields, 1, 1), [{ id: 'a' }, { id: 'b', section: 'Security' }, { id: 'c', section: 'Security' }]);
  assert.deepEqual(shiftThingField(fields, 2, -1), [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  assert.deepEqual(shiftThingField(fields, 2, 1), fields);
});
