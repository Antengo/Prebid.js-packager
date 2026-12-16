const fs = require('fs');
const path = require('path');

// Docker Hub refused anonymous pulls on 2026-12-16 and stopped Deploy Prebid.
describe('Dockerfile', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'Dockerfile'), 'utf8');

  it('pulls its base image from Amazon ECR Public, not Docker Hub', () => {
    const from = text.split('\n').filter((line) => /^FROM /.test(line));
    expect(from).toEqual(['FROM public.ecr.aws/docker/library/node:24-alpine']);
  });
});
