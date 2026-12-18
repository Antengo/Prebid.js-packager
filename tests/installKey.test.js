let { installKey, parseInstallKey, featureFlags } = require('../src/installKey.js');
let { generatePackageManifests } = require('../src/packageBuilder.js');
let { getPrebidInstallList, validateConfigs } = require('../src/configLoader');

describe('features left out of a build', () => {
    let pkg = { filename: 'a.js', modules: [] };

    it('keeps the plain version as the key when none are', () => {
        expect(installKey('10.23.0')).toBe('10.23.0');
        expect(installKey('10.23.0', [])).toBe('10.23.0');
        expect(parseInstallKey('10.23.0')).toEqual({ version: '10.23.0', disableFeatures: [] });
        expect(featureFlags([])).toBe('');
    });

    it('gives the same version a second key, in any order of features', () => {
        let key = installKey('10.23.0', ['VIDEO', 'AUDIO', 'VIDEO']);
        expect(key).toBe(installKey('10.23.0', ['AUDIO', 'VIDEO']));
        expect(parseInstallKey(key)).toEqual({ version: '10.23.0', disableFeatures: ['AUDIO', 'VIDEO'] });
        expect(parseInstallKey(installKey('1.0.0', ['UID2_CSTG']))).toEqual({ version: '1.0.0', disableFeatures: ['UID2_CSTG'] });
    });

    it('keeps GREEDY disabled, which --disable alone would turn back on', () => {
        expect(featureFlags(['AUDIO', 'VIDEO'])).toBe(' --disable GREEDY,AUDIO,VIDEO');
        expect(featureFlags(['GREEDY'])).toBe(' --disable GREEDY');
    });

    it('installs one build per set of features, and bundles each package from its own', () => {
        let config = {
            full: { version: '10.23.0', packages: [pkg] },
            banner: { version: '10.23.0', disableFeatures: ['VIDEO'], packages: [{ filename: 'b.js', modules: [] }] }
        };
        let keys = getPrebidInstallList(config);
        expect(keys).toEqual(['10.23.0', installKey('10.23.0', ['VIDEO'])]);
        let installs = {};
        keys.forEach(key => { installs[key] = { installPath: key, buildDir: key }; });
        let manifests = generatePackageManifests(config, installs, {});
        expect(manifests['a.js'].installPath).toBe('10.23.0');
        expect(manifests['b.js'].installPath).toBe(keys[1]);
    });

    it('rejects anything that is not a feature name', () => {
        let valid = disableFeatures => validateConfigs({ a: { version: '10.23.0', disableFeatures, packages: [pkg] } })[0];
        expect(valid(undefined)).toBe(true);
        expect(valid(['VIDEO', 'UID2_CSTG'])).toBe(true);
        ['VIDEO', ['video'], ['VIDEO; rm -rf /'], [1]].forEach(bad => expect(valid(bad)).toBe(false));
    });
});
