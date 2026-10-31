FROM node:24-trixie-slim

WORKDIR /app

# Install English language data for Xberg's bundled Tesseract engine.
RUN apt-get update && \
	apt-get install -y --no-install-recommends \
		build-essential \
		procps \
		lsof \
		iproute2 \
		python3 \
		tesseract-ocr-eng && \
	rm -rf /var/lib/apt/lists/*

# Point the bundled engine at Debian's installed language data.
ENV TESSDATA_PREFIX=/usr/share/tesseract-ocr/5/tessdata

COPY package.json package-lock.json ./
RUN npm install --omit=dev

COPY . .
RUN npm install -g @pixlcore/xyrun

CMD ["xyrun", "node", "index.js"]
