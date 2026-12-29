FROM debian:trixie-slim AS build

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates clang curl git lld \
  && rm -rf /var/lib/apt/lists/*

# Blood itself, one fixed version. The checksums are from the release's SHA256SUMS.txt.
ARG BLOOD_VERSION=0.0.26
RUN case "$(uname -m)" in \
    x86_64) arch=x86_64 sha=48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6 ;; \
    aarch64) arch=arm64 sha=5dfb7513c951b806aa32caf6c2bfedefd07e509571634624f5f27062ad219870 ;; \
    *) echo "Blood has no release for $(uname -m)" >&2; exit 1 ;; \
  esac \
  && curl -fsSL -o /tmp/blood.tar.gz "https://github.com/anomalyco/blood/releases/download/v$BLOOD_VERSION/blood-$BLOOD_VERSION-linux-$arch.tar.gz" \
  && echo "$sha  /tmp/blood.tar.gz" | sha256sum --check --quiet \
  && mkdir -p /opt/blood \
  && tar -xzf /tmp/blood.tar.gz -C /opt/blood \
  && rm /tmp/blood.tar.gz
ENV PATH="/opt/blood:$PATH"

WORKDIR /src
COPY . .
RUN ./build.sh

FROM debian:trixie-slim
LABEL app=captions

COPY --from=build /src/.blood-web/serve /app/serve
COPY --from=build /src/dist /app/dist

WORKDIR /app
USER nobody
EXPOSE 8080

# The image has no curl, so bash asks the server itself.
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET /healthz HTTP/1.1\\r\\nHost: localhost\\r\\nConnection: close\\r\\n\\r\\n' >&3 && read -r _ status _ <&3 && [ \"$status\" = 200 ]"]

CMD ["/app/serve", "/app/dist"]
