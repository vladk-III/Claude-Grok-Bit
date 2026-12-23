#pragma once
#include <string>

/// Keeps this computer from going to sleep by itself for as long as the program
/// runs; the screen may still turn off and lock. False, with why, if it can't.
bool keep_awake(std::string & error);
