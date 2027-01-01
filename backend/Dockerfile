FROM --platform=$BUILDPLATFORM golang:1.27 AS build
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o /server ./cmd/api \
    && CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o /restore-project ./cmd/restore-project \
    && CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o /assign-project-owner ./cmd/assign-project-owner
# The LLM service (deploy/compose.llm.yaml) runs from the same image with entrypoint /llm.
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o /llm ./cmd/llm
# Docker's healthcheck for the API and the LLM service; the runtime image has no shell or wget.
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -o /healthcheck ./cmd/healthcheck

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /server /server
# Operators restore a deleted project and make a user Owner with these (deploy/README.md).
COPY --from=build /restore-project /restore-project
COPY --from=build /assign-project-owner /assign-project-owner
COPY --from=build /llm /llm
COPY --from=build /healthcheck /healthcheck
ENTRYPOINT ["/server"]
