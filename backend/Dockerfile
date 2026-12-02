FROM eclipse-temurin:21.0.12_8-jdk-noble AS build
WORKDIR /build
COPY .mvn/ .mvn/
COPY mvnw pom.xml ./
COPY src/ src/
RUN sh ./mvnw --batch-mode --no-transfer-progress -DskipTests package \
    && cp target/clinic-queue-backend-*.jar /build/clinic-queue.jar

FROM eclipse-temurin:21.0.12_8-jre-noble
WORKDIR /app
COPY --from=build /build/clinic-queue.jar ./clinic-queue.jar
ENV SPRING_PROFILES_ACTIVE=production
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=60.0", "-jar", "/app/clinic-queue.jar"]
