FROM mcr.microsoft.com/dotnet/sdk:10.0 as build
WORKDIR /app
COPY Server/API/API.csproj /app/Server/API/
COPY Server/Core/Core.csproj /app/Server/Core/
COPY Server/DataAccess/DataAccess.csproj /app/Server/DataAccess/
RUN dotnet restore Server/API/API.csproj
COPY Server/ /app/Server/ 

RUN dotnet publish Server/API/API.csproj -c Release -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app/Server/API
COPY --from=build /app/publish .
COPY Client/ /app/Client/

CMD ["dotnet","API.dll"]