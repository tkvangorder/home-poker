# Packages the jar that Gradle has already built and tested; nothing is compiled here.
#   ./gradlew :poker-server:bootJar && docker build -t home-poker .

FROM eclipse-temurin:25.0.5.1_2-jre-noble AS layers
WORKDIR /build
# .dockerignore leaves out the "-plain" jar, so exactly one matches.
COPY poker-server/build/libs/poker-server-*.jar app.jar
RUN java -Djarmode=tools -jar app.jar extract --layers --destination layers

FROM eclipse-temurin:25.0.5.1_2-jre-noble
RUN useradd --system --no-create-home --shell /usr/sbin/nologin poker
WORKDIR /app
# Libraries first: they rarely change, so most deploys only download the last layer.
COPY --from=layers /build/layers/dependencies/ ./
COPY --from=layers /build/layers/spring-boot-loader/ ./
COPY --from=layers /build/layers/snapshot-dependencies/ ./
COPY --from=layers /build/layers/application/ ./
USER poker
EXPOSE 8080

# The actuator needs a sign-in, so this asks for the public start page. The image has no curl.
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --start-interval=3s CMD \
  ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET / HTTP/1.0\\r\\n\\r\\n' >&3 && head -n 1 <&3 | grep -q ' 200'"]

# No shell in between: Java must get SIGTERM itself, as it saves every game when it stops.
# The heap gets 60% of the container's memory limit; the rest is for threads, classes and buffers.
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=60", "-XX:+ExitOnOutOfMemoryError", "-jar", "app.jar"]
