/* global QUnit */
import metaTemplate from '../scripts/build/meta.template';
import gm from '../src/gm';

const { test, module } = QUnit;

module('Userscript metadata');

/**
 * Returns the values of the `@grant` lines of the metadata template.
 *
 * @returns {string[]} Grants.
 */
const getGrants = () => metaTemplate
    .split('\n')
    .map((line) => line.match(/^\/\/\s+@grant\s+(\S+)\s*$/))
    .filter((match) => match)
    .map((match) => match[1]);

test('Grants every AdGuard API function the assistant uses', (assert) => {
    // CoreLibs gives an ADG_* function only to a script with
    // `@namespace adguard` and the matching `@grant` (AG-63107).
    const grants = getGrants();
    const used = Object.keys(gm).filter((key) => key.startsWith('ADG_'));

    assert.ok(used.length > 0, 'The assistant uses the AdGuard API');
    used.forEach((api) => {
        assert.ok(grants.includes(api), `${api} is granted`);
    });
    assert.ok(/^\/\/\s+@namespace\s+adguard\s*$/m.test(metaTemplate), 'The namespace is adguard');
});
