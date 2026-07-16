# ADR-016: Data-classification model

Status: Accepted

Resources and field paths can be classified as Public, Internal, Confidential, Restricted, Secret Reference, Personal Data, Sensitive Personal Data, Authentication Data, Financial Data, or Health Data. Classification drives masking, retention, evidence handling, and AI routing. Tenant classifications may extend handling policy without weakening platform fail-closed rules. Classification is operational metadata and is not itself a legal determination.
