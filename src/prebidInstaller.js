
let path        = require('path'),
    Promise     = require('bluebird'),
    lerna       = require('lerna'),
    shell       = require('shelljs'),
    del         = require('del'),
    targz       = require('targz'),
    semver      = require('semver'),
    exec        = require('child_process').exec,
    sanitizeFn  = require('sanitize-filename'),
    crypto      = require('crypto'),
    through2    = require('through2'),
    lodash      = require('lodash'),
    fs          = require('fs'),
    { parseInstallKey, featureFlags } = require('./installKey.js');

function install(versions, config, getAdapter) {
    let workingDir = path.join(config.workingDir, 'prebid');
    let outputDir = path.join(config.outputDir, 'prebid');

    let cacheAdapter = getAdapter('cache');

    let cachedManifests = {};

    return (
        // load cache if present
        new Promise((resolve, reject) => {
            Promise.all(versions.map(version => cacheAdapter(version)))
                .then(results => {
                    results.forEach(result => {
                        if(result) {
                            Object.assign(cachedManifests, result);
                        }
                    });
                    resolve(versions.reduce((memo, curr) => {
                        if (!cachedManifests[curr]) {
                            memo.push(curr);
                        }
                        return memo;
                    }, []));
                });
        })

        // download .tgz files of each version specified
        .then(results => Promise.all(results.map(version => new Promise((resolve, reject) => {
            // version is an install key: the Prebid version and the features left out
            let { version: prebidVersion, disableFeatures } = parseInstallKey(version);
            let npmVersion = prebidVersion;
            let sanitizedVersion = sanitize(version);
            let installPath = path.join(workingDir, 'packages', sanitizedVersion);

            if (semver.valid(prebidVersion)) {
                npmVersion = 'prebid.js@' + prebidVersion;
            }

            console.log(`Cleaning prebid installer working directory for version ${version} ...`);
            del.sync(path.join(workingDir, version));

            shell.mkdir('-p', installPath);

            console.log(`Installing ${npmVersion}...`);

            exec(
                `npm pack ${npmVersion}`,
                {cwd: installPath},
                (err, stdout) => err ? reject(err) : resolve({
                    version,
                    npmVersion,
                    disableFeatures,
                    sanitizedVersion,
                    installPath,
                    tgzFile: path.join(installPath, stdout.toString().trim())
                })
            );
        }))))

        // expand .tgz files
        .then(prebids => Promise.all(prebids.map(prebid => new Promise((resolve, reject) => {
            targz.decompress({
                src: prebid.tgzFile,
                dest: prebid.installPath,
                tar: {
                    map: function(header) {
                       header.name = header.name.replace(/^package\b/, '.');
                       return header;
                    },

                    // rename packages in package.json to prevent tooling errors
                    mapStream: function(fileStream, header) {
                        if (header.name === './package.json') {
                            let chunks = [];
                            return fileStream.pipe(through2(
                                function(chunk, enc, cb) {
                                    chunks.push(chunk);
                                    cb();
                                },
                                function(cb) {
                                    let pkg = JSON.parse(Buffer.concat(chunks).toString());

                                    // make the names unique to help lerna operate correctly
                                    pkg.name = crypto.createHash("md5")
                                        .update(prebid.version)
                                        .digest('hex')
                                        .substring(0, 7);

                                    if (config.globalVarName) {
                                        console.log('Using', config.globalVarName, 'instead of', pkg.globalVarName)
                                        pkg.globalVarName = config.globalVarName
                                    }
                                    pkg.dependencies = lodash.omit(pkg.dependencies, ['eslint-plugin-prebid'])
                                    pkg.devDependencies = lodash.omit(pkg.devDependencies, ['eslint-plugin-prebid'])

                                    // webpack 5.108+ no longer depends on terser-webpack-plugin, but Prebid's
                                    // webpack.conf.js still requires it. Ensure lerna hoist installs it.
                                    pkg.devDependencies = pkg.devDependencies || {}
                                    if (!pkg.devDependencies['terser-webpack-plugin'] &&
                                        !(pkg.dependencies && pkg.dependencies['terser-webpack-plugin'])) {
                                        pkg.devDependencies['terser-webpack-plugin'] = '^5.3.11'
                                    }

                                    // add the build commands to the script file for lerna to execute
                                    pkg.scripts.build = 'gulp build' + featureFlags(prebid.disableFeatures);
                                    pkg.scripts.bundle = 'gulp bundle' + featureFlags(prebid.disableFeatures);

                                    let strContents = JSON.stringify(pkg, null, 2);

                                    this.push(Buffer.from(strContents));
                                    cb();
                                }
                            ));
                        }
                        return fileStream;
                    }
                }
            }, function(err) {
                if (err) {
                    return reject(err);
                }

                resolve(prebid);
            })
        }))))

        // patch ESM/CJS interop issues in newer Prebid versions
        .then(prebids => {
            prebids.forEach(prebid => {
                let buildOptsFile = path.join(prebid.installPath, 'customize', 'buildOptions.mjs');
                if (fs.existsSync(buildOptsFile)) {
                    let content = fs.readFileSync(buildOptsFile, 'utf8');
                    if (content.includes("import { validate } from 'schema-utils'")) {
                        content = content.replace(
                            "import { validate } from 'schema-utils'",
                            "import pkg from 'schema-utils';\nconst { validate } = pkg"
                        );
                        fs.writeFileSync(buildOptsFile, content);
                        console.log(`Patched ${buildOptsFile} for CJS/ESM interop`);
                    }
                }
            });
            return prebids;
        })

        // install version dependencies and run build
        .then(files => {
            let versions = files.map(file => file.version);

            if (!files.length) {
                return [];
            }
            return new lerna.InitCommand([], {
                loglevel: 'silent'
            }, workingDir).run()
                .then(() => {
                    console.log(`Installing Prebid.js dependencies for versions: ${versions}...`);

                    return new lerna.BootstrapCommand([], {
                        loglevel: 'silent',
                        hoist: true
                    }, workingDir).run();

                }).then(() => {
                    console.log(`Building Prebid.js versions: ${versions}...`);

                    // lerna run command uses console.log... so silence by replacement
                    let oldLog = console.log;
                    console.log = () => {
                    };

                    // run the command we created in package.json earlier
                    return new lerna.RunCommand(['build'], {
                        loglevel: 'silent',
                        parallel: false
                    }, workingDir).run()
                        .then(() => {
                            console.log = oldLog
                        })

                }).then(() => files.map(file => Object.assign(file, {
                    buildDir: path.join(file.installPath, 'build/dist')
                })))
        })

        // copy files to build destination
        .then(prebids => Promise.all(prebids.map(prebid => new Promise((resolve, reject) => {
            let outputDirForVersion = path.join(outputDir, prebid.sanitizedVersion);

            del.sync(outputDirForVersion);

            shell.mkdir('-p', outputDirForVersion);
            shell.cp(path.join(prebid.buildDir, '*'), outputDirForVersion);

            fs.readdir(outputDirForVersion, (err, list) => {
                if (err) {
                    return reject(err);
                }

                prebid.buildFiles = list;
                resolve(prebid);
            });
        }))))
        .then((prebids) => {
            return prebids.reduce((memo, result) => {
                memo[result.version] = result
                return memo
            }, cachedManifests)
        })
    );

    function sanitize(name) {
        return sanitizeFn(name, {
            replacement: '~'
        })
    }

    function clean() {
        console.log("Cleaning prebid installer working directory...");
        del.sync(workingDir);
    }
}

module.exports = {
    install
};