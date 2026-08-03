# TCG Battle Arena - Docker Configuration
FROM node:18-alpine

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install --production

# Copy application files
COPY server.js cards.json ./
COPY index.html style.css client.js ./

# Create data directory for persistence
RUN mkdir -p /app/data

# Expose ports (HTTP and WebSocket)
EXPOSE 3000 8080

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/ || exit 1

# Start the application
CMD ["node", "server.js"]
