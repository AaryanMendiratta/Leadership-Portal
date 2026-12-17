FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt requirements-aws.txt ./
RUN pip install --no-cache-dir -r requirements-aws.txt
COPY . .
ENV PORT=8080
EXPOSE 8080
CMD gunicorn -b 0.0.0.0:${PORT} -w 2 app:app
