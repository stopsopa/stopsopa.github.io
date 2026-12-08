/**
 * Tweak this code
 */

import matcher from './matcher.ts';

// const express = require('express');

const router = express.Router({ caseSensitive: true, strict: true });

router.post('/matcher', matcher);



export // middleware