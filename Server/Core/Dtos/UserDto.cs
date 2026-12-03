
public record CreateUserRequest(
    string FullName,
    string Password,
    string Email
);

public record LoginUserRequest(
    string Email,
    string Password
);

public record UserResponse(
    Guid Id,
    string FullName,
    string Email
);