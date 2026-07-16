# ADR-033: Kafka and RabbitMQ adapters

Status: Accepted

Messaging tests reference stored connections and secret references. Queue messages never contain broker credentials. A bounded adapter supports Kafka and RabbitMQ publish/consume, schema/header/payload checks, correlation, and cleanup.

Consumers enforce message and timeout limits. Future brokers implement the interface without tenant permissions or unrelated data.
