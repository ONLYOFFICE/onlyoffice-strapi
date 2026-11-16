/*
 * (c) Copyright Ascensio System SIA 2026
 *
 * MIT Licensed
 */

module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/server/src'],
  transform: {
    '^.+\\.(t|j)sx?$': ['@swc/jest', { jsc: { target: 'es2021' }, module: { type: 'commonjs' } }],
  },
};
