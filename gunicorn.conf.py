# Gunicorn configuration file

# Maximum size of HTTP request line in bytes (0-8190, or 0 for unlimited)
# Set to maximum allowed value to handle longer URLs
limit_request_line = 8190

# Bind address
bind = '0.0.0.0:8000'

# Number of worker processes: set with the WORKERS env var (see Dockerfile)

# Worker class (threads let one worker serve parallel asset requests)
worker_class = 'gthread'
threads = 4

# Timeout in seconds
timeout = 30
