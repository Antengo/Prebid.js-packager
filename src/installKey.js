/**
 * The name one Prebid.js install goes by. Prebid compiles features (VIDEO,
 * NATIVE, ...) in or out of every file of a version, so the same version with
 * different features is a second install, with its own directory and build.
 *
 * A version with no disabled features goes by the version itself, as before.
 */
const SEPARATOR = '__no_';

function installKey(version, disableFeatures) {
    let features = Array.from(new Set(disableFeatures || [])).sort();
    return features.length ? version + SEPARATOR + features.join('.') : version;
}

function parseInstallKey(key) {
    let index = key.lastIndexOf(SEPARATOR);
    return index === -1
        ? { version: key, disableFeatures: [] }
        : { version: key.slice(0, index), disableFeatures: key.slice(index + SEPARATOR.length).split('.') };
}

/**
 * The gulp flags for an install. Prebid disables GREEDY by default, but not
 * once --disable is given, so it is listed again.
 */
function featureFlags(disableFeatures) {
    return disableFeatures.length
        ? ' --disable ' + Array.from(new Set(['GREEDY'].concat(disableFeatures))).join(',')
        : '';
}

module.exports = {
    installKey,
    parseInstallKey,
    featureFlags
};
