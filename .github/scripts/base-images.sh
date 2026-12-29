#!/usr/bin/env bash
# Picks where each base image comes from. The public registries refuse shared
# runners now and then (a download limit), so each image is pulled from the
# first of three that answers; all three carry the same official Docker images.
# NODE_IMAGE, NGINX_IMAGE and PHP_IMAGE come in as public.ecr.aws names, and the
# names that worked are handed to the job's next steps.
set -uo pipefail

FROM=public.ecr.aws/docker/library
SOURCES="${BASE_IMAGE_SOURCES:-$FROM mirror.gcr.io/library docker.io/library}"

for var in NODE_IMAGE NGINX_IMAGE PHP_IMAGE; do
  image="${!var:-}"
  [ -n "$image" ] || continue
  found=
  for round in 1 2; do
    for source in $SOURCES; do
      if docker pull -q "$source/${image#"$FROM"/}"; then
        found="$source/${image#"$FROM"/}"
        break 2
      fi
    done
    [ "$round" = 2 ] || sleep "${BASE_IMAGE_WAIT:-20}"
  done
  if [ -z "$found" ]; then
    echo "::error::$image could not be downloaded from any registry"
    exit 1
  fi
  echo "$var=$found" >> "${GITHUB_ENV:?}"
done
