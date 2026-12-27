FROM node:22-alpine
RUN install -d -o 1000 -g 1000 -m 700 /tmp/turbofire
COPY --from=agent package.json /opt/turbofire/
COPY --from=agent src /opt/turbofire/src
COPY server.js record.js package.json /app/
WORKDIR /app
USER 1000:1000
CMD ["node", "--import", "/opt/turbofire/src/agent.js", "/app/server.js"]
