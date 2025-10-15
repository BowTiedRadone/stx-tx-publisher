#!/usr/bin/env node

import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import axios from "axios";

const parseArgs = () => {
  const args = process.argv.slice(2);
  const config = {
    privateKey: "",
    contractName: "",
    contractPath: "",
    stacksCliPath: "",
    nodeUrl: "http://localhost:20443",
    feeRate: 10000000,
    testnet: true,
    postconditionMode: "deny",
  };

  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case "--private-key":
        config.privateKey = args[++i];
        break;
      case "--contract-name":
        config.contractName = args[++i];
        break;
      case "--contract-path":
        config.contractPath = args[++i];
        break;
      case "--stacks-cli-path":
        config.stacksCliPath = args[++i];
        break;
      case "--node-url":
        config.nodeUrl = args[++i];
        break;
      case "--fee-rate":
        config.feeRate = parseInt(args[++i]);
        break;
      case "--postcondition-mode":
        config.postconditionMode = args[++i];
        break;
      case "--help":
      case "-h":
        showUsage();
        process.exit(0);
      default:
        console.error(`Unknown option: ${args[i]}`);
        showUsage();
        process.exit(1);
    }
  }

  return config;
};

const showUsage = () => {
  console.log(`Usage: ${path.basename(process.argv[1])} [options]

Required Parameters:
  --private-key KEY           Private key for signing the transaction
  --contract-name NAME        Name of the contract
  --contract-path PATH        Path to the .clar contract file
  --stacks-cli-path PATH      Path to the stacks-cli binary

Optional Parameters:
  --node-url URL              Stacks node RPC URL (default: http://localhost:20443)
  --fee-rate RATE             Fee rate in microSTX (default: 10_000_000)
  --postcondition-mode MODE   Postcondition mode: allow or deny (default: deny)
  --help, -h                  Show this help message

Example:
  node publish.js \\
    --private-key "your-private-key-here" \\
    --contract-name "my-contract" \\
    --contract-path "./contracts/my-contract.clar" \\
    --stacks-cli-path "./stacks-cli"
`);
};

// Get address from private key.
const getAddressFromPrivateKey = (stacksCliPath, privateKey, testnet) => {
  const args = ["addresses", privateKey];
  if (testnet) {
    args.push("--testnet");
  }

  const output = execFileSync(stacksCliPath, args).toString().trim();
  const parsed = JSON.parse(output);
  return parsed.STX;
};

// Get nonce from node.
const getNonce = async (nodeUrl, address) => {
  try {
    const response = await axios.get(`${nodeUrl}/v2/accounts/${address}`);
    return response.data.nonce;
  } catch (error) {
    throw new Error(`Failed to get nonce: ${error.message}`);
  }
};

// Generate transaction hex using stacks-cli.
const generateTransactionHex = (config, nonce) => {
  const args = [
    "publish",
    config.privateKey,
    config.feeRate.toString(),
    nonce.toString(),
    config.contractName,
    config.contractPath,
  ];

  if (config.testnet) {
    args.push("--testnet");
  }

  if (config.postconditionMode && config.postconditionMode !== "deny") {
    args.push("--postcondition-mode", config.postconditionMode);
  }

  console.log(`Generating transaction with stacks-cli...`);
  const txHex = execFileSync(config.stacksCliPath, args, {
    maxBuffer: 1024 * 1024 * 10, // 10MB buffer
  })
    .toString()
    .trim();

  return txHex;
};

// Broadcast transaction to a node's v2/transactions endpoint.
const broadcastTransaction = async (nodeUrl, txHex) => {
  try {
    console.log(`Broadcasting transaction to ${nodeUrl}/v2/transactions...`);

    const response = await axios.post(
      `${nodeUrl}/v2/transactions`,
      Buffer.from(txHex, "hex"),
      {
        headers: {
          "Content-Type": "application/octet-stream",
        },
      }
    );

    return response.data;
  } catch (error) {
    if (error.response && error.response.data) {
      throw new Error(
        `Broadcast failed: ${JSON.stringify(error.response.data)}`
      );
    }
    throw new Error(`Broadcast failed: ${error.message}`);
  }
};

const main = async () => {
  try {
    const config = parseArgs();

    // Validate required arguments.
    if (
      !config.privateKey ||
      !config.contractName ||
      !config.contractPath ||
      !config.stacksCliPath
    ) {
      console.error("Error: Missing required arguments");
      showUsage();
      process.exit(1);
    }

    // Check if contract file exists.
    if (!fs.existsSync(config.contractPath)) {
      console.error(`Error: Contract file not found: ${config.contractPath}`);
      process.exit(1);
    }

    // Check if stacks-cli exists.
    if (!fs.existsSync(config.stacksCliPath)) {
      console.error(`Error: Stacks CLI not found: ${config.stacksCliPath}`);
      process.exit(1);
    }

    // Read contract code.
    const contractCode = fs.readFileSync(config.contractPath, "utf8");
    console.log(`Contract: ${config.contractName}`);
    console.log(`Contract size: ${contractCode.length} bytes`);

    // Get address from private key.
    const address = getAddressFromPrivateKey(
      config.stacksCliPath,
      config.privateKey,
      config.testnet
    );
    console.log(`Address: ${address}`);

    const nonce = await getNonce(config.nodeUrl, address);
    console.log(`Nonce: ${nonce}`);

    // Generate transaction hex.
    const txHex = generateTransactionHex(config, nonce);
    console.log(`Transaction hex generated.`);

    // Broadcast transaction.
    const result = await broadcastTransaction(config.nodeUrl, txHex);

    console.log("Transaction broadcasted successfully!");
    console.log(`Transaction ID: ${result}`);
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
};

main();
