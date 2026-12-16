# Docker Hub refused anonymous pulls on 2026-12-16 (401, then 429) and stopped
# Deploy Prebid; Amazon ECR Public serves the same official image.
FROM public.ecr.aws/docker/library/node:24-alpine

RUN apk update && \
    apk add git g++ make py3-pip

WORKDIR /packager
COPY package*.json ./
RUN npm install
COPY . .
ENTRYPOINT ["npm", "--prefix", "/packager", "run", "package"]