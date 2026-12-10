# Larkspur Mutual: commercial package quoting

Demo target app for the runner test engine: six steps (Account, Property, General liability, Workers' compensation, Pricing, Review and bind) with 37 tabs, rating, cross-tab rules and producer/underwriter roles.

```sh
docker build -t larkspur . && docker run -p 3000:3000 larkspur
```

Accounts: `qa-producer` and `qa-underwriter` (passwords from `PRODUCER_PASSWORD` and `UNDERWRITER_PASSWORD`; defaults in `server.mjs`).
