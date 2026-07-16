# Messaging testing guide

Create Kafka or RabbitMQ metadata with secret references, never credentials. Tests use bounded publish/consume, destination allowlists, message and timeout limits, correlation, schema/header/payload assertions, dead-letter expectations, and cleanup. Broker adapters run only in the isolated execution network.
